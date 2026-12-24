/**
 * Angebote auf dem Server: Auswahl (nur Leistungs-IDs + Rabatt) → Preise aus der Datenbank →
 * Rechenkern → eingefrorener Schnappschuss. Beträge vom Client werden nie übernommen.
 */
import { createHash, randomBytes } from "node:crypto";
import { Prisma, type Offer } from "@prisma/client";
import prisma from "@/lib/prisma";
import { isValidDiscount } from "@/lib/pricing";
import { describeProblem, selectionProblem, type Condition } from "@/lib/conditions";
import { isValidQuantity, quantityLimits } from "@/lib/quantity";
import {
  calculateQuote,
  fromCents,
  quoteServiceFromEuro,
  rulesFor,
  type EuroService,
  type Quote,
  type QuoteLine,
  type QuoteRules,
  type RecurringTotal,
} from "@/lib/quote";

export const MAX_OFFER_ITEMS = 200;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** DB-Zeile (mit Kategorie) → Kern-Leistung. Einzige Umwandlung für Server und Summen-Nachweis. */
export function quoteServiceFromRow(row: Omit<EuroService, "category"> & { serviceType: { name: string } }, quantity?: number) {
  return quoteServiceFromEuro({ ...row, category: row.serviceType.name }, quantity);
}

/** Mengen aus der Anfrage: { [serviceId]: Zahl } */
function parseQuantities(raw: unknown): Record<string, unknown> | null {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  return raw as Record<string, unknown>;
}

/** Rechnet eine Auswahl mit den aktuellen Preisen, Bedingungen und Regeln des Mandanten. */
export async function quoteSelection(
  tenantId: string,
  serviceIds: unknown,
  discountPercent: unknown,
  opts: { gender?: string; quantities?: unknown } = {}
): Promise<Result<Quote>> {
  if (!Array.isArray(serviceIds) || serviceIds.some((id) => typeof id !== "string" || id === "")) {
    return { ok: false, error: "Auswahl ungültig (serviceIds)" };
  }
  if (serviceIds.length > MAX_OFFER_ITEMS) return { ok: false, error: "Zu viele Leistungen in einem Angebot" };
  if (new Set(serviceIds).size !== serviceIds.length) return { ok: false, error: "Eine Leistung ist doppelt gewählt" };
  const discount = discountPercent === undefined || discountPercent === null ? 0 : discountPercent;
  if (!isValidDiscount(discount)) return { ok: false, error: "Rabatt muss zwischen 0 und 100 % liegen" };
  const quantities = parseQuantities(opts.quantities);
  if (!quantities) return { ok: false, error: "Mengen ungültig" };
  const ids = serviceIds as string[];

  const [services, tenant, conditions] = await Promise.all([
    prisma.tenantService.findMany({
      where: {
        id: { in: ids },
        tenantId,
        isActive: true,
        ...(opts.gender !== undefined ? { gender: opts.gender, serviceType: { isActive: true } } : {}),
      },
      include: { serviceType: { select: { name: true } } },
    }),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { tier3At: true, tier5At: true } }),
    ids.length === 0
      ? Promise.resolve([] as Condition[])
      : prisma.serviceCondition.findMany({
          where: { tenantId, OR: [{ serviceId: { in: ids } }, { targetId: { in: ids }, kind: "excludes" }] },
          select: { kind: true, serviceId: true, targetId: true },
        }),
  ]);
  if (services.length !== ids.length) return { ok: false, error: "Leistung nicht gefunden oder nicht mehr aktiv" };

  const byId = new Map(services.map((s) => [s.id, s]));
  const problem = selectionProblem(ids, conditions as Condition[]);
  if (problem) {
    // Namen fehlender Voraussetzungen nachladen (nur eigener Mandant)
    const missing = (problem.kind === "showIf" ? problem.targetIds : [problem.targetId]).filter((id) => !byId.has(id));
    const extra = missing.length
      ? await prisma.tenantService.findMany({ where: { tenantId, id: { in: missing } }, select: { id: true, name: true } })
      : [];
    const names = new Map([...services, ...extra].map((s) => [s.id, s.name]));
    return { ok: false, error: describeProblem(problem, (id) => names.get(id) ?? "eine andere Leistung") };
  }

  for (const key of Object.keys(quantities)) {
    if (!byId.has(key)) return { ok: false, error: "Menge für eine nicht gewählte Leistung" };
  }
  const ordered: { row: (typeof services)[number]; quantity?: number }[] = [];
  for (const id of ids) {
    const row = byId.get(id)!;
    if (row.priceType === "quantity" && !row.isPackage) {
      const limits = quantityLimits(row);
      const q = quantities[id] ?? limits.min;
      if (!isValidQuantity(q, limits)) {
        return { ok: false, error: `Menge für „${row.name}“ muss zwischen ${limits.min} und ${limits.max} liegen (Schritt ${limits.step})` };
      }
      ordered.push({ row, quantity: q });
    } else {
      if (quantities[id] !== undefined) return { ok: false, error: `„${row.name}“ hat keine Menge` };
      ordered.push({ row });
    }
  }
  return {
    ok: true,
    value: calculateQuote(
      ordered.map(({ row, quantity }) => quoteServiceFromRow(row, quantity)),
      discount,
      rulesFor(tenant)
    ),
  };
}

/** Mengen eines Angebots (für "neues Angebot mit aktuellen Preisen"). */
export const quantitiesOf = (lines: QuoteLine[]): Record<string, number> =>
  Object.fromEntries(lines.filter((l) => l.quantity !== undefined).map((l) => [l.serviceId, l.quantity!]));

/** Felder des Kunden, die die Kundenliste anzeigt – abgeleitet aus dem Angebot. */
export function customerSummary(quote: Quote) {
  return {
    selectedAreas: quote.lines.map((l) => ({ name: l.name, price: fromCents(l.unitCents) })),
    totalPrice: fromCents(quote.totalCents),
    discountPercent: quote.discountBp / 100,
  };
}

export function offerData(
  quote: Quote,
  ctx: {
    tenantId: string;
    customerId?: string | null;
    leadId?: string | null;
    gender?: string | null;
    adminId?: string | null;
    /** Gültigkeit in Tagen ab jetzt (Mandanteneinstellung) */
    validityDays?: number | null;
    now?: Date;
  }
): Prisma.OfferUncheckedCreateInput {
  return {
    tenantId: ctx.tenantId,
    customerId: ctx.customerId ?? null,
    leadId: ctx.leadId ?? null,
    validUntil: ctx.validityDays ? validUntilFrom(ctx.validityDays, ctx.now) : null,
    gender: ctx.gender ?? null,
    rules: quote.rules as unknown as Prisma.InputJsonValue,
    lines: quote.lines as unknown as Prisma.InputJsonValue,
    singleTotalCents: quote.singleTotalCents,
    subtotalCents: quote.subtotalCents,
    discountBp: quote.discountBp,
    discountCents: quote.discountCents,
    totalCents: quote.totalCents,
    recurring: quote.recurring.length > 0 ? (quote.recurring as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
    priceFrom: quote.priceFrom,
    createdById: ctx.adminId ?? null,
  };
}

/** Was der Client über ein gespeichertes Angebot erfährt (für Anzeige, PDF, E-Mail). */
export interface OfferDto {
  id: string;
  createdAt: string;
  rules: QuoteRules;
  lines: QuoteLine[];
  singleTotalCents: number;
  subtotalCents: number;
  discountBp: number;
  discountCents: number;
  totalCents: number;
  currency: string;
  recurring: RecurringTotal[];
  priceFrom: boolean;
  validUntil: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
}

export function toOfferDto(o: Offer): OfferDto {
  return {
    id: o.id,
    createdAt: o.createdAt.toISOString(),
    rules: o.rules as unknown as QuoteRules,
    lines: o.lines as unknown as QuoteLine[],
    singleTotalCents: o.singleTotalCents,
    subtotalCents: o.subtotalCents,
    discountBp: o.discountBp,
    discountCents: o.discountCents,
    totalCents: o.totalCents,
    currency: o.currency,
    recurring: Array.isArray(o.recurring) ? (o.recurring as unknown as RecurringTotal[]) : [],
    priceFrom: o.priceFrom,
    validUntil: o.validUntil?.toISOString() ?? null,
    sentAt: o.sentAt?.toISOString() ?? null,
    acceptedAt: o.acceptedAt?.toISOString() ?? null,
  };
}

/** Preisfelder vom Client werden nicht mehr angenommen – nur noch die Auswahl. */
export function rejectsClientPrices(body: Record<string, unknown>): string | null {
  if (body.serviceIds === undefined && (body.totalPrice !== undefined || body.selectedAreas !== undefined)) {
    return "Preise berechnet der Server. Bitte die Seite neu laden und erneut speichern.";
  }
  return null;
}

export const MIN_VALIDITY_DAYS = 1;
export const MAX_VALIDITY_DAYS = 365;

/** Gültig bis Ende des Tages (Europe/Berlin ≈ 23:59 UTC+1) nach `days` Tagen. */
export function validUntilFrom(days: number, now = new Date()): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days, 22, 59, 59));
  return d;
}

export const isExpired = (o: { validUntil: Date | null }, now = new Date()) => Boolean(o.validUntil && o.validUntil < now);

/** Annahme-Link: zufälliges Token; in der DB liegt nur der Hash. */
export function newAcceptToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashAcceptToken(token) };
}
export const hashAcceptToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const isTokenShape = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);

/** Basis-URL für Links in E-Mails. */
export function publicBaseUrl(fallbackOrigin: string): string {
  return (process.env.PUBLIC_BASE_URL || process.env.NEXTAUTH_URL || fallbackOrigin).replace(/\/+$/, "");
}

/** Gültigkeit neuer Angebote des Mandanten (Tage). */
export async function validityDaysOf(db: Pick<Prisma.TransactionClient, "tenant">, tenantId: string): Promise<number | null> {
  const t = await db.tenant.findUnique({ where: { id: tenantId }, select: { offerValidityDays: true } });
  return t?.offerValidityDays ?? null;
}
