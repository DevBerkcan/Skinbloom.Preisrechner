/**
 * Preis-Hilfen für den Rechner. Gerechnet wird ausschließlich im Rechenkern
 * (`@/lib/quote`, in Cent); hier stehen nur Anpassungen an das Treatment-Format der UI.
 */
import type { PRICING_TYPE, Treatment } from "@/app/types/types";
import {
  DEFAULT_RULES,
  calculateQuote,
  countsForTier,
  fromCents,
  quoteServiceFromEuro,
  tierForCount as coreTierForCount,
  unitCents,
  type QuoteRules,
  type QuoteService,
} from "@/lib/quote";

export const TIER_3 = "ab 3 Areale";
export const TIER_5 = "ab 5 Areale";
export const SINGLE = "Einzelpreis pro Behandlung";
const COURSE = "Kurspreis";

/** Gültiger Preis = endliche Zahl > 0. Leere Werte, 0 und Unsinn gelten als "kein Preis". */
export function validPrice(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** Für API-Eingaben: Staffelpreis normalisieren, fehlend → null. */
export function normalizeTierPrice(value: unknown): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value.replace(",", ".")) : value;
  return validPrice(n) ?? null;
}

export function singlePrice(t: Treatment): number {
  return validPrice(t.pricing[SINGLE]) ?? validPrice(t.pricing[COURSE]) ?? 0;
}

export const isPackage = (t: Treatment) => t.package !== undefined;

/** Treatment (UI) → Leistung des Rechenkerns – über dieselbe Umwandlung wie der Server. */
export function toQuoteService(t: Treatment, category = "", quantity?: number): QuoteService {
  return quoteServiceFromEuro(
    {
      id: t.id,
      name: t.name,
      category,
      isPackage: isPackage(t),
      priceSingle: singlePrice(t),
      priceArea3: validPrice(t.pricing[TIER_3]) ?? null,
      priceArea5: validPrice(t.pricing[TIER_5]) ?? null,
      priceType: t.priceType ?? null,
      unit: t.unit ?? null,
      surchargePercent: t.surchargePercent ?? null,
      minPrice: t.minPrice ?? null,
      recurringInterval: t.interval ?? null,
      priceFrom: t.priceFrom ?? false,
    },
    t.priceType === "quantity" ? quantity ?? t.quantity?.min ?? 1 : undefined
  );
}

/** Rechnet eine Auswahl im Rechenkern. Rabatt außerhalb 0–100 gilt als 0. */
export function quoteFor(
  items: { treatment: Treatment; category?: string; quantity?: number }[],
  discountPercent = 0,
  rules: QuoteRules = DEFAULT_RULES
) {
  const discount = isValidDiscount(discountPercent) ? discountPercent : 0;
  return calculateQuote(items.map((i) => toQuoteService(i.treatment, i.category, i.quantity)), discount, rules);
}

/** Staffelstufe nach Anzahl gewählter Areale (heutige Regel: über alle Kategorien). */
export function tierForCount(count: number, rules: QuoteRules = DEFAULT_RULES): PRICING_TYPE {
  return coreTierForCount(count, rules);
}

/** Zählt für die Staffel: Staffel-Leistungen ohne Pakete (Festpreis, Menge, Zuschlag zählen nicht). */
export const countsTowardTier = (t: Treatment) => countsForTier(toQuoteService(t));

/** Staffelstufe einer Auswahl – Pakete zählen nicht als Areal. */
export function tierForItems(treatments: Treatment[], rules: QuoteRules = DEFAULT_RULES): PRICING_TYPE {
  return tierForCount(treatments.filter(countsTowardTier).length, rules);
}

/** Summe einer Auswahl mit der passenden Staffelstufe. */
export function totalFor(treatments: Treatment[], rules: QuoteRules = DEFAULT_RULES): number {
  return fromCents(quoteFor(treatments.map((treatment) => ({ treatment })), 0, rules).subtotalCents);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Preis einer Leistung in einer Staffelstufe – genau wie bisher:
 * Area5 nutzt nur "ab 5", Area3 nur "ab 3"; fehlt der Wert, gilt der Einzelpreis.
 */
export function priceForTier(t: Treatment, tier: PRICING_TYPE, rules: QuoteRules = DEFAULT_RULES): number {
  return fromCents(unitCents(toQuoteService(t), tier, rules));
}

/** Welche Staffelspalten in einer Kategorie überhaupt Werte haben. */
export function tierColumns(all: Treatment[]) {
  const treatments = all.filter(countsTowardTier);
  return {
    tier5: treatments.some((t) => validPrice(t.pricing[TIER_5]) !== undefined),
    tier3: treatments.some((t) => validPrice(t.pricing[TIER_3]) !== undefined),
  };
}

export interface TierHint {
  /** Wie viele Areale noch fehlen. */
  missing: number;
  /** Ersparnis auf die bisherige Auswahl, wenn die Stufe erreicht ist. */
  savings: number;
}

/**
 * Hinweis auf die nächste Staffelstufe – nur wenn sie die bisherige Auswahl
 * tatsächlich günstiger macht. Sonst null.
 */
export function nextTierHint(selection: Treatment[], rules: QuoteRules = DEFAULT_RULES): TierHint | null {
  const treatments = selection.filter(countsTowardTier);
  const count = treatments.length;
  if (count === 0) return null;
  const current = tierForCount(count, rules);
  const sumAt = (tier: PRICING_TYPE) => treatments.reduce((s, t) => s + unitCents(toQuoteService(t), tier, rules), 0);
  const now = sumAt(current);

  for (const [threshold, tier] of [[rules.tier3At, "Area3"], [rules.tier5At, "Area5"]] as const) {
    if (count >= threshold) continue;
    const savings = fromCents(now - sumAt(tier));
    if (savings > 0) return { missing: threshold - count, savings };
  }
  return null;
}

export type PackageAdvice =
  /** Paket gewählt und enthaltene Leistungen zusätzlich einzeln gewählt. */
  | { kind: "overlap"; pkg: Treatment; duplicates: Treatment[]; savings: number }
  /** Paket nicht gewählt, ersetzt aber gewählte Einzelleistungen günstiger. */
  | { kind: "cheaper"; pkg: Treatment; replaces: Treatment[]; savings: number };

/** Auswahl nach dem Wechsel zum Paket: enthaltene Einzelleistungen raus, Paket rein. */
export function switchToPackage(selection: Treatment[], pkg: Treatment): Treatment[] {
  const included = new Set(pkg.package?.itemIds ?? []);
  const rest = selection.filter((t) => !included.has(t.id) && t.id !== pkg.id);
  return [...rest, pkg];
}

/**
 * Hinweise zu Paketen für die aktuelle Auswahl.
 * - overlap: immer, sobald etwas doppelt bezahlt würde.
 * - cheaper: nur wenn die Gesamtsumme nach dem Wechsel wirklich sinkt
 *   (inkl. Staffel-Effekt auf die übrigen Leistungen).
 */
export function packageAdvice(selection: Treatment[], catalog: Treatment[], rules: QuoteRules = DEFAULT_RULES): PackageAdvice[] {
  const selectedIds = new Set(selection.map((t) => t.id));
  const now = totalFor(selection, rules);
  const advice: PackageAdvice[] = [];

  for (const pkg of catalog) {
    if (!pkg.package || pkg.package.itemIds.length === 0) continue;
    const covered = selection.filter((t) => !isPackage(t) && pkg.package!.itemIds.includes(t.id));
    if (covered.length === 0) continue;
    const savings = round2(now - totalFor(switchToPackage(selection, pkg), rules));

    if (selectedIds.has(pkg.id)) {
      advice.push({ kind: "overlap", pkg, duplicates: covered, savings });
    } else if (savings > 0) {
      advice.push({ kind: "cheaper", pkg, replaces: covered, savings });
    }
  }
  // Doppelte zuerst, dann größte Ersparnis
  return advice.sort((a, b) => (a.kind === b.kind ? b.savings - a.savings : a.kind === "overlap" ? -1 : 1));
}

/** Rabatt in Prozent: endliche Zahl von 0 bis 100. */
export const isValidDiscount = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;

/**
 * Bereinigt eine Rabatt-Eingabe während des Tippens: nur Ziffern und ein Komma,
 * keine führenden Nullen ("020" → "20"), höchstens zwei Nachkommastellen.
 */
export function sanitizeDiscountInput(raw: string): string {
  let s = raw.replace(/\./g, ",").replace(/[^\d,]/g, "");
  const comma = s.indexOf(",");
  if (comma >= 0) s = s.slice(0, comma + 1) + s.slice(comma + 1).replace(/,/g, "").slice(0, 2);
  s = s.replace(/^0+(?=\d)/, "");
  return s.startsWith(",") ? "0" + s : s;
}

/** Wert einer (bereinigten) Rabatt-Eingabe; leer = 0, außerhalb 0–100 = null. */
export function parseDiscountInput(text: string): number | null {
  if (text === "") return 0;
  const v = parseFloat(text.replace(",", "."));
  return isValidDiscount(v) ? v : null;
}

export const formatDiscountInput = (v: number) => String(v).replace(".", ",");
