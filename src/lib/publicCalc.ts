/**
 * Öffentlicher Rechner: was Besucher sehen dürfen – und nichts darüber hinaus.
 * Keine Rabatte, keine internen IDs außer Leistungs-IDs, keine Kontakt- oder Kundendaten.
 * Gerechnet wird immer auf dem Server mit dem Rechenkern (ohne Rabatt).
 */
import type { Tenant } from "@prisma/client";
import prisma from "@/lib/prisma";
import type { Interval, Quote, QuoteLine, RecurringTotal } from "@/lib/quote";
import { canRecur, isInterval, isPriceType, toCents } from "@/lib/quote";
import { vocabularyOf, type Vocabulary } from "@/lib/terms";
import { quantityLimits, type QuantityLimits } from "@/lib/quantity";
import { activeConditions } from "@/lib/calculatorData";
import { featureError } from "@/lib/plans";
import type { Condition } from "@/lib/conditions";

export { PRICE_MODES, PRICE_MODE_LABELS, RANGE_PERCENT, isPriceMode, priceModeOf, priceRange, type PriceMode } from "@/lib/priceModes";
import { priceModeOf, priceRange, type PriceMode } from "@/lib/priceModes";

export interface PublicItem {
  id: string;
  name: string;
  isPackage: boolean;
  /** Einzelpreis (bei Menge: je Einheit; beim festen Zuschlag: Betrag) – nur im Modus "immediate" */
  singleCents?: number;
  /** nur gesetzt, wenn nicht Staffel */
  priceType?: "fixed" | "quantity" | "surcharge";
  /** Menge × Einheit: Einheit und Rahmen der Eingabe */
  unit?: string;
  quantity?: QuantityLimits;
  /** wiederkehrend */
  interval?: Interval;
  /** nur im Modus "immediate" */
  surchargePercent?: number;
  minCents?: number;
  priceFrom?: true;
  /** Beispielpreis – nur im Modus "immediate" (ohne Preise ist nichts zu kennzeichnen) */
  isExample?: true;
}
export interface PublicCategory {
  name: string;
  items: PublicItem[];
}
export interface PublicCatalog {
  /** je Dimensionswert ("" ohne Dimension) */
  genders: { gender: string; categories: PublicCategory[] }[];
  /** Bedingungen zwischen den hier angebotenen Leistungen */
  conditions: Condition[];
}

/** Tenant-Daten, die eine öffentliche Seite braucht. Bewusst eine Positivliste. */
export interface PublicTenant {
  slug: string;
  name: string;
  logoUrl: string | null;
  mainColor: string;
  secondaryColor: string;
  priceMode: PriceMode;
  hasPrivacyNotice: boolean;
  vocabulary: Vocabulary;
}

export function toPublicTenant(t: Tenant): PublicTenant {
  return {
    slug: t.slug,
    name: t.name,
    logoUrl: t.logoUrl,
    mainColor: t.mainColor,
    secondaryColor: t.secondaryColor,
    priceMode: priceModeOf(t),
    hasPrivacyNotice: Boolean(t.privacyNotice),
    vocabulary: vocabularyOf(t),
  };
}

/** Mandant für öffentliche Seiten: nur aktiv, mit eingeschaltetem Online-Rechner und passendem Tarif. */
export async function findPublicTenant(slug: string) {
  const tenant = await prisma.tenant.findFirst({ where: { slug, isActive: true, publicEnabled: true, deletedAt: null } });
  return tenant && !featureError(tenant, "publicCalculator") ? tenant : null;
}

export async function publicCatalog(tenantId: string, mode: PriceMode): Promise<PublicCatalog> {
  const [tenant, services, conditions] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { dimensionOptions: true } }),
    prisma.tenantService.findMany({
      where: { tenantId, isActive: true, serviceType: { isActive: true } },
      select: {
        id: true,
        name: true,
        gender: true,
        isPackage: true,
        priceSingle: true,
        sortOrder: true,
        priceType: true,
        unit: true,
        quantityMin: true,
        quantityMax: true,
        quantityStep: true,
        surchargePercent: true,
        minPrice: true,
        recurringInterval: true,
        priceFrom: true,
        isExample: true,
        serviceType: { select: { name: true, sortOrder: true } },
      },
      orderBy: [{ serviceType: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
    }),
    activeConditions(tenantId),
  ]);
  const prices = mode === "immediate";
  const genders = new Map<string, Map<string, PublicItem[]>>();
  for (const s of services) {
    const byCat = genders.get(s.gender) ?? new Map<string, PublicItem[]>();
    genders.set(s.gender, byCat);
    const items = byCat.get(s.serviceType.name) ?? [];
    byCat.set(s.serviceType.name, items);
    const type = !s.isPackage && isPriceType(s.priceType) && s.priceType !== "tiered" ? s.priceType : null;
    const item: PublicItem = { id: s.id, name: s.name, isPackage: s.isPackage };
    if (prices) item.singleCents = toCents(s.priceSingle);
    if (type) item.priceType = type;
    if (type === "quantity") {
      item.quantity = quantityLimits(s);
      if (s.unit) item.unit = s.unit;
    }
    if (type && canRecur(type) && isInterval(s.recurringInterval)) item.interval = s.recurringInterval;
    if (prices) {
      if (type === "surcharge" && s.surchargePercent && s.surchargePercent > 0) item.surchargePercent = s.surchargePercent;
      if (s.minPrice && s.minPrice > 0) item.minCents = toCents(s.minPrice);
      if (s.priceFrom) item.priceFrom = true;
      if (s.isExample) item.isExample = true;
    }
    items.push(item);
  }
  const order = tenant?.dimensionOptions ?? [];
  const rank = (g: string) => (order.indexOf(g) + 1 || 99);
  const offered = new Set(services.map((s) => s.id));
  return {
    genders: [...genders.entries()]
      .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
      .map(([gender, cats]) => ({ gender, categories: [...cats.entries()].map(([name, items]) => ({ name, items })) })),
    conditions: conditions.filter((c) => offered.has(c.serviceId) && offered.has(c.targetId)),
  };
}

export type PublicLine = Pick<
  QuoteLine,
  "serviceId" | "name" | "unitCents" | "singleCents" | "priceType" | "quantity" | "unit" | "unitPriceCents" | "surchargeBp" | "minApplied" | "interval" | "priceFrom"
>;

export type PublicQuoteView =
  | {
      mode: "immediate";
      count: number;
      lines: PublicLine[];
      singleTotalCents: number;
      totalCents: number;
      recurring: RecurringTotal[];
      priceFrom: boolean;
    }
  | {
      mode: "range";
      count: number;
      lowCents: number;
      highCents: number;
      recurring: { interval: Interval; lowCents: number; highCents: number }[];
    }
  | { mode: "afterContact"; count: number };

const PUBLIC_LINE_KEYS = [
  "serviceId", "name", "unitCents", "singleCents", "priceType", "quantity", "unit", "unitPriceCents", "surchargeBp", "minApplied", "interval", "priceFrom",
] as const;
const publicLine = (l: QuoteLine): PublicLine =>
  Object.fromEntries(PUBLIC_LINE_KEYS.filter((k) => l[k] !== undefined).map((k) => [k, l[k]])) as unknown as PublicLine;

/** Sicht auf ein Ergebnis je Preis-Modus. `reveal` = nach Kontaktangabe (Anfrage abgeschickt). */
export function publicQuoteView(quote: Quote, mode: PriceMode, reveal = false): PublicQuoteView {
  const count = quote.lines.length;
  if (mode === "immediate" || (mode === "afterContact" && reveal)) {
    return {
      mode: "immediate",
      count,
      lines: quote.lines.map(publicLine),
      singleTotalCents: quote.singleTotalCents,
      totalCents: quote.totalCents,
      recurring: quote.recurring,
      priceFrom: quote.priceFrom,
    };
  }
  if (mode === "range") {
    return {
      mode: "range",
      count,
      ...priceRange(quote.totalCents),
      recurring: quote.recurring.map((r) => ({ interval: r.interval, ...priceRange(r.totalCents) })),
    };
  }
  return { mode: "afterContact", count };
}
