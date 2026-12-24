/** Preis-Modi des öffentlichen Rechners (rein, auch im Browser nutzbar). */
export const PRICE_MODES = ["immediate", "range", "afterContact"] as const;
export type PriceMode = (typeof PRICE_MODES)[number];
export const PRICE_MODE_LABELS: Record<PriceMode, string> = {
  immediate: "Preis sofort anzeigen",
  range: "Preis als Spanne anzeigen",
  afterContact: "Preis erst nach Kontaktangabe",
};
export const isPriceMode = (v: unknown): v is PriceMode => typeof v === "string" && (PRICE_MODES as readonly string[]).includes(v);
export const priceModeOf = (t: { publicPriceMode: string }): PriceMode => (isPriceMode(t.publicPriceMode) ? t.publicPriceMode : "afterContact");

/** Spanne: ±10 %, auf volle 10 € nach außen gerundet. */
export const RANGE_PERCENT = 10;
const STEP_CENTS = 1000;
export function priceRange(totalCents: number): { lowCents: number; highCents: number } {
  if (totalCents <= 0) return { lowCents: 0, highCents: 0 };
  const low = Math.floor((totalCents * (100 - RANGE_PERCENT)) / 100 / STEP_CENTS) * STEP_CENTS;
  const high = Math.ceil((totalCents * (100 + RANGE_PERCENT)) / 100 / STEP_CENTS) * STEP_CENTS;
  return { lowCents: Math.max(0, low), highCents: Math.max(high, STEP_CENTS) };
}
