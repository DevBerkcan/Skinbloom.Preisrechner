/** Texte zu Angebotszeilen und Summen – einheitlich für Rechner, PDF und E-Mail (rein). */
import { formatEuro } from "@/lib/format";
import { formatQuantity } from "@/lib/quantity";
import { fromCents, type Interval, type QuoteLine, type RecurringTotal } from "@/lib/quote";

export const INTERVAL_ADJECTIVE: Record<Interval, string> = {
  week: "wöchentlich",
  month: "monatlich",
  quarter: "vierteljährlich",
  year: "jährlich",
};
export const INTERVAL_NOUN: Record<Interval, string> = { week: "Woche", month: "Monat", quarter: "Quartal", year: "Jahr" };

const pct = (bp: number) => `${String(bp / 100).replace(".", ",")} %`;

/** Zusatzangabe einer Zeile, z. B. "12 m² × 5,00 €" oder "20 % Zuschlag · Mindestpreis". Leer = keine. */
export function lineDetail(l: Pick<QuoteLine, "quantity" | "unit" | "unitPriceCents" | "surchargeBp" | "minApplied" | "interval" | "priceType">): string {
  const parts: string[] = [];
  if (l.quantity !== undefined && l.unitPriceCents !== undefined) {
    parts.push(`${formatQuantity(l.quantity)}${l.unit ? ` ${l.unit}` : ""} × ${formatEuro(fromCents(l.unitPriceCents))}`);
  }
  if (l.priceType === "surcharge") parts.push(l.surchargeBp ? `Zuschlag ${pct(l.surchargeBp)}` : "Zuschlag");
  if (l.minApplied) parts.push("Mindestpreis");
  if (l.interval) parts.push(INTERVAL_ADJECTIVE[l.interval]);
  return parts.join(" · ");
}

/** Preis einer Zeile als Text: "ab 49,00 €", "120,00 € / Monat". */
export function linePrice(l: Pick<QuoteLine, "unitCents" | "priceFrom" | "interval">): string {
  return `${l.priceFrom ? "ab " : ""}${formatEuro(fromCents(l.unitCents))}${l.interval ? ` / ${INTERVAL_NOUN[l.interval]}` : ""}`;
}

/** "zzgl. monatlich 120,00 €" */
export function recurringText(r: RecurringTotal, from = false): string {
  return `zzgl. ${INTERVAL_ADJECTIVE[r.interval]} ${from ? "ab " : ""}${formatEuro(fromCents(r.totalCents))}`;
}

/** Gesamtbetrag mit "ab", falls nötig. */
export const totalText = (cents: number, from: boolean) => `${from ? "ab " : ""}${formatEuro(fromCents(cents))}`;
