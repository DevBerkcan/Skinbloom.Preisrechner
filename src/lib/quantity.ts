/** Mengen bei "Menge × Einheit" (rein, Browser und Server). */

export const MAX_QUANTITY = 100_000;

export interface QuantityLimits {
  min: number;
  max: number;
  step: number;
}

const pos = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

export function quantityLimits(s: { quantityMin?: number | null; quantityMax?: number | null; quantityStep?: number | null }): QuantityLimits {
  const step = pos(s.quantityStep) ?? 1;
  const min = pos(s.quantityMin) ?? step;
  const max = Math.min(pos(s.quantityMax) ?? MAX_QUANTITY, MAX_QUANTITY);
  return { min, max: Math.max(min, max), step };
}

/** Liegt die Menge im Rahmen und auf dem Raster (Schrittweite ab Minimum)? */
export function isValidQuantity(q: unknown, l: QuantityLimits): q is number {
  if (typeof q !== "number" || !Number.isFinite(q) || q <= 0) return false;
  if (q < l.min - 1e-9 || q > l.max + 1e-9) return false;
  if (Math.abs(q * 1000 - Math.round(q * 1000)) > 1e-6) return false; // höchstens 3 Nachkommastellen
  const steps = (q - l.min) / l.step;
  return Math.abs(steps - Math.round(steps)) < 1e-6;
}

/** Eingabe auf den gültigen Rahmen und das Raster bringen (für die Oberfläche). */
export function clampQuantity(q: number, l: QuantityLimits): number {
  if (!Number.isFinite(q)) return l.min;
  const bounded = Math.min(l.max, Math.max(l.min, q));
  const snapped = l.min + Math.round((bounded - l.min) / l.step) * l.step;
  const v = Math.min(l.max, Math.max(l.min, snapped));
  return Math.round(v * 1000) / 1000;
}

/** "12,5" → 12.5; ungültig → NaN */
export const parseQuantityInput = (s: string) => {
  const t = s.trim().replace(/\s/g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(t) ? parseFloat(t) : NaN;
};

export const formatQuantity = (q: number) =>
  q.toLocaleString("de-DE", { maximumFractionDigits: 3 });
