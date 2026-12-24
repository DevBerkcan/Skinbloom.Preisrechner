/** Online-Anfragen (Leads): Status, Eingabeprüfung, Darstellung. */
import { MAX_OPTION_LENGTH } from "@/lib/terms";
import { EMAIL_PATTERN, cleanText, countLinks } from "@/lib/text";

export const LEAD_STATUSES = ["new", "contacted", "appointment", "won", "lost"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: "Neu",
  contacted: "Kontaktiert",
  appointment: "Termin",
  won: "Gewonnen",
  lost: "Verloren",
};
export const isLeadStatus = (v: unknown): v is LeadStatus => typeof v === "string" && (LEAD_STATUSES as readonly string[]).includes(v);

export const LEAD_KINDS = ["inquiry", "appointment"] as const;
export type LeadKind = (typeof LEAD_KINDS)[number];
export const LEAD_KIND_LABELS: Record<LeadKind, string> = { inquiry: "Anfrage", appointment: "Terminwunsch" };

export const PREFERRED_TIMES = ["morning", "afternoon", "evening"] as const;
export const PREFERRED_TIME_LABELS: Record<(typeof PREFERRED_TIMES)[number], string> = {
  morning: "vormittags",
  afternoon: "nachmittags",
  evening: "abends",
};

export const LEAD_LIMITS = { name: 100, email: 200, phone: 40, message: 2000, note: 2000, links: 2 } as const;
export const LEAD_CONSENT_VERSION = "lead-2026-12";

export interface LeadInput {
  kind: LeadKind;
  name: string;
  email: string;
  phone: string | null;
  message: string | null;
  preferredDate: Date | null;
  preferredTime: string | null;
  gender: string | null;
  source: "page" | "widget";
}

/** Prüft die Formulardaten. Termin muss heute oder später und höchstens ein Jahr entfernt sein. */
export function parseLeadInput(body: Record<string, unknown>, now = new Date()): { ok: true; value: LeadInput } | { ok: false; error: string } {
  const kind = body.kind === "appointment" ? "appointment" : "inquiry";
  const name = cleanText(body.name, LEAD_LIMITS.name);
  if (!name || name.length < 2) return { ok: false, error: "Bitte Ihren Namen angeben" };
  const email = cleanText(body.email, LEAD_LIMITS.email);
  if (!email || !EMAIL_PATTERN.test(email)) return { ok: false, error: "Bitte eine gültige E-Mail-Adresse angeben" };
  const phone = cleanText(body.phone, LEAD_LIMITS.phone);
  if (phone && !/^[+()\d\s/-]{5,}$/.test(phone)) return { ok: false, error: "Telefonnummer ungültig" };
  const message = cleanText(body.message, LEAD_LIMITS.message);
  if (message && countLinks(message) > LEAD_LIMITS.links) return { ok: false, error: "Bitte keine Links in der Nachricht" };
  if (countLinks(name) > 0) return { ok: false, error: "Bitte Ihren Namen angeben" };
  if (body.consent !== true) return { ok: false, error: "Bitte der Verarbeitung Ihrer Angaben zustimmen" };

  let preferredDate: Date | null = null;
  let preferredTime: string | null = null;
  if (kind === "appointment") {
    if (typeof body.preferredDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(body.preferredDate)) {
      return { ok: false, error: "Bitte ein Wunschdatum angeben" };
    }
    preferredDate = new Date(`${body.preferredDate}T00:00:00.000Z`);
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const max = new Date(today);
    max.setUTCFullYear(max.getUTCFullYear() + 1);
    if (Number.isNaN(preferredDate.getTime()) || preferredDate < today || preferredDate > max) {
      return { ok: false, error: "Wunschdatum muss in der Zukunft liegen (höchstens ein Jahr)" };
    }
    if (body.preferredTime !== undefined && body.preferredTime !== null && body.preferredTime !== "") {
      if (!(PREFERRED_TIMES as readonly unknown[]).includes(body.preferredTime)) return { ok: false, error: "Tageszeit ungültig" };
      preferredTime = body.preferredTime as string;
    }
  }
  const gender = cleanText(body.gender, MAX_OPTION_LENGTH);
  return {
    ok: true,
    value: {
      kind,
      name,
      email,
      phone,
      message,
      preferredDate,
      preferredTime,
      gender,
      source: body.source === "widget" ? "widget" : "page",
    },
  };
}

export const formatDateDe = (d: Date) =>
  d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Berlin" });

/** Datum ohne Uhrzeit (DB-Typ DATE) als TT.MM.JJJJ – unabhängig von der Zeitzone. */
export const formatPlainDate = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join(".");

/** Webhook-Inhalt für eine Anfrage (geht an das vom Mandanten eingerichtete System). */
export function leadPayload(
  lead: {
    id: string; status: string; kind: string; name: string; email: string; phone: string | null; message: string | null;
    preferredDate: Date | null; preferredTime: string | null; gender: string | null; source: string; createdAt: Date;
  },
  offer: { id: string; totalCents: number; currency: string; validUntil: Date | null; lines: unknown } | null
) {
  return {
    lead: {
      id: lead.id,
      status: lead.status,
      kind: lead.kind,
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      message: lead.message,
      preferredDate: lead.preferredDate ? lead.preferredDate.toISOString().slice(0, 10) : null,
      preferredTime: lead.preferredTime,
      gender: lead.gender,
      source: lead.source,
      createdAt: lead.createdAt.toISOString(),
    },
    offer: offer
      ? {
          id: offer.id,
          totalCents: offer.totalCents,
          currency: offer.currency,
          validUntil: offer.validUntil?.toISOString() ?? null,
          lines: (offer.lines as { serviceId: string; name: string; unitCents: number }[]).map((l) => ({
            serviceId: l.serviceId,
            name: l.name,
            unitCents: l.unitCents,
          })),
        }
      : null,
  };
}
