/**
 * Prüfung der Phase-4-Felder einer Leistung (Preisart, Einheit, Mengen, Zuschlag, Mindestpreis,
 * Intervall, "ab") und der Bedingungen – gemeinsam für Einzel-Speichern, gesammeltes Speichern und CSV.
 */
import { CONDITION_KINDS, MAX_CONDITIONS_PER_SERVICE, type Condition, type ConditionKind } from "@/lib/conditions";
import { MAX_QUANTITY } from "@/lib/quantity";
import { PRICE_TYPES, canRecur, isInterval, isPriceType, type Interval, type PriceType } from "@/lib/quote";

export const MAX_PRICE = 1_000_000;
export const MAX_UNIT_LENGTH = 20;
export const MAX_SURCHARGE_PERCENT = 1000;

export interface PricingFields {
  priceType: PriceType;
  unit: string | null;
  quantityMin: number | null;
  quantityMax: number | null;
  quantityStep: number | null;
  surchargePercent: number | null;
  minPrice: number | null;
  recurringInterval: Interval | null;
  priceFrom: boolean;
}
export const PRICING_KEYS = [
  "priceType", "unit", "quantityMin", "quantityMax", "quantityStep", "surchargePercent", "minPrice", "recurringInterval", "priceFrom",
] as const satisfies readonly (keyof PricingFields)[];

/** Felder, deren Änderung einen Beispielpreis zum geprüften Preis macht. */
export const PRICE_KEYS = ["priceSingle", "priceArea3", "priceArea5", "minPrice", "surchargePercent", "priceType"] as const;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const threeDecimals = (v: number) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6;
const optPositive = (v: unknown, max: number) =>
  v === null || v === "" ? null : typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max && threeDecimals(v) ? v : undefined;

/**
 * Liest die Phase-4-Felder aus einer Eingabe (nur vorhandene Schlüssel) und prüft das
 * Zusammenspiel mit den bestehenden Werten. Liefert nur die zu speichernden Felder.
 */
export function parsePricingFields(
  raw: Record<string, unknown>,
  existing: PricingFields & { isPackage: boolean },
  isPackage = existing.isPackage
): Result<Partial<PricingFields>> {
  const out: Partial<PricingFields> = {};
  if (raw.priceType !== undefined) {
    if (!isPriceType(raw.priceType)) return { ok: false, error: `Preisart muss eine von ${PRICE_TYPES.join(", ")} sein` };
    out.priceType = raw.priceType;
  }
  if (raw.unit !== undefined) {
    if (raw.unit === null || raw.unit === "") out.unit = null;
    else if (typeof raw.unit !== "string" || raw.unit.trim().length > MAX_UNIT_LENGTH || /[<>]/.test(raw.unit)) {
      return { ok: false, error: `Einheit: höchstens ${MAX_UNIT_LENGTH} Zeichen` };
    } else out.unit = raw.unit.trim() || null;
  }
  for (const key of ["quantityMin", "quantityMax", "quantityStep"] as const) {
    if (raw[key] === undefined) continue;
    const v = optPositive(raw[key], MAX_QUANTITY);
    if (v === undefined) return { ok: false, error: `Mengen müssen leer oder Zahlen über 0 bis ${MAX_QUANTITY} sein (höchstens 3 Nachkommastellen)` };
    out[key] = v;
  }
  if (raw.surchargePercent !== undefined) {
    const v = optPositive(raw.surchargePercent, MAX_SURCHARGE_PERCENT);
    if (v === undefined) return { ok: false, error: `Zuschlag muss leer oder zwischen 0 und ${MAX_SURCHARGE_PERCENT} % liegen` };
    out.surchargePercent = v;
  }
  if (raw.minPrice !== undefined) {
    const v = raw.minPrice === 0 ? null : optPositive(raw.minPrice, MAX_PRICE);
    if (v === undefined) return { ok: false, error: "Mindestpreis muss leer oder eine Zahl bis 1.000.000 sein" };
    out.minPrice = v;
  }
  if (raw.recurringInterval !== undefined) {
    if (raw.recurringInterval === null || raw.recurringInterval === "") out.recurringInterval = null;
    else if (!isInterval(raw.recurringInterval)) return { ok: false, error: "Intervall muss week, month, quarter oder year sein" };
    else out.recurringInterval = raw.recurringInterval;
  }
  if (raw.priceFrom !== undefined) {
    if (typeof raw.priceFrom !== "boolean") return { ok: false, error: "„ab“-Preis muss ja oder nein sein" };
    out.priceFrom = raw.priceFrom;
  }

  const merged = { ...existing, ...out };
  if (isPackage) {
    // Pakete haben immer einen Festpreis ohne Staffel – andere Preisarten passen nicht dazu
    if (merged.priceType !== "tiered") return { ok: false, error: "Pakete haben einen Festpreis – Preisart bitte auf Staffel lassen" };
    if (merged.recurringInterval) return { ok: false, error: "Pakete können nicht wiederkehrend sein" };
  }
  if (merged.recurringInterval && !canRecur(merged.priceType)) {
    return { ok: false, error: "Wiederkehrend sind nur Festpreis und Menge × Einheit" };
  }
  if (merged.priceType === "quantity") {
    if (!merged.unit) return { ok: false, error: "Für Menge × Einheit bitte eine Einheit angeben (z. B. m², Std., Stück, km)" };
    if (merged.quantityMin !== null && merged.quantityMax !== null && merged.quantityMin > merged.quantityMax) {
      return { ok: false, error: "Mindestmenge ist größer als die Höchstmenge" };
    }
  }
  return { ok: true, value: out };
}

export const pricingDefaults = (): PricingFields => ({
  priceType: "tiered",
  unit: null,
  quantityMin: null,
  quantityMax: null,
  quantityStep: null,
  surchargePercent: null,
  minPrice: null,
  recurringInterval: null,
  priceFrom: false,
});

export const pricingOf = (s: { [K in keyof PricingFields]?: unknown } & { isPackage?: boolean }): PricingFields & { isPackage: boolean } => ({
  ...pricingDefaults(),
  ...(Object.fromEntries(PRICING_KEYS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])) as Partial<PricingFields>),
  priceType: isPriceType(s.priceType) ? s.priceType : "tiered",
  recurringInterval: isInterval(s.recurringInterval) ? s.recurringInterval : null,
  isPackage: Boolean(s.isPackage),
});

/** Bedingungen einer Leistung aus der Eingabe { requires: [], excludes: [], showIf: [] }. */
export function parseConditionInput(raw: unknown, serviceId: string, tenantId: string): Result<(Condition & { tenantId: string })[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Bedingungen ungültig" };
  const out: (Condition & { tenantId: string })[] = [];
  for (const kind of CONDITION_KINDS) {
    const list = (raw as Record<string, unknown>)[kind];
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.some((x) => typeof x !== "string" || x === "")) return { ok: false, error: "Bedingungen ungültig" };
    for (const targetId of new Set(list as string[])) out.push({ kind: kind as ConditionKind, serviceId, targetId, tenantId });
  }
  if (out.length > MAX_CONDITIONS_PER_SERVICE) return { ok: false, error: `Höchstens ${MAX_CONDITIONS_PER_SERVICE} Bedingungen je Leistung` };
  return { ok: true, value: out };
}

/** Wurde ein Preis geändert? Dann ist es kein (ungeprüfter) Beispielpreis mehr. */
export function touchesPrice(data: Record<string, unknown>, existing: Record<string, unknown>): boolean {
  return PRICE_KEYS.some((k) => data[k] !== undefined && data[k] !== existing[k]);
}
