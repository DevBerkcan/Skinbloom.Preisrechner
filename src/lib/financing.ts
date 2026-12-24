/**
 * Ratenfinanzierung je Mandant.
 *
 * Grundsatz: Raten werden nur angezeigt, wenn der Mandant die Finanzierung
 * eingeschaltet UND vollständig konfiguriert hat (Anbieter, Link, Mindestbetrag,
 * Laufzeiten, Sollzins, effektiver Jahreszins, Pflichttext). Sonst gar nichts.
 * Beträge in Cent, Zinssätze in Basispunkten (1 % = 100 bp).
 */

export interface FinancingConfig {
  provider: string;
  url: string;
  minAmountCents: number;
  termsMonths: number[];
  nominalRateBp: number;
  effectiveRateBp: number;
  legalText: string;
}

/** Gespeicherter Stand (alle Felder optional, solange ausgeschaltet). */
export interface FinancingRow {
  enabled: boolean;
  provider: string | null;
  url: string | null;
  minAmountCents: number | null;
  termsMonths: number[];
  nominalRateBp: number | null;
  effectiveRateBp: number | null;
  legalText: string | null;
}

export const LIMITS = {
  providerMax: 100,
  legalTextMax: 3000,
  termMin: 1,
  termMax: 120,
  termsMax: 6,
  rateMaxBp: 3000, // 30 % p. a.
  minAmountMaxCents: 100_000_00,
} as const;

/** Effektiver Jahreszins, der sich bei monatlicher Verzinsung allein aus dem Sollzins ergibt (ohne Gebühren). */
export function impliedEffectiveRateBp(nominalRateBp: number): number {
  const r = nominalRateBp / 10_000 / 12;
  return Math.round((Math.pow(1 + r, 12) - 1) * 10_000);
}

const isHttpsUrl = (v: unknown): v is string => {
  if (typeof v !== "string") return false;
  try {
    return new URL(v).protocol === "https:";
  } catch {
    return false;
  }
};

const isIntIn = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/**
 * Prüft die Angaben. Liefert die Liste der fehlenden/ungültigen Punkte (leer = vollständig).
 */
export function financingProblems(row: Omit<FinancingRow, "enabled">): string[] {
  const problems: string[] = [];
  if (!row.provider?.trim()) problems.push("Anbieter fehlt");
  else if (row.provider.length > LIMITS.providerMax) problems.push("Anbieter ist zu lang");
  if (!isHttpsUrl(row.url)) problems.push("Link muss mit https:// beginnen");
  if (!isIntIn(row.minAmountCents, 0, LIMITS.minAmountMaxCents)) problems.push("Mindestbetrag fehlt");
  const terms = row.termsMonths ?? [];
  if (terms.length === 0) problems.push("Laufzeiten fehlen");
  else if (terms.length > LIMITS.termsMax) problems.push(`Höchstens ${LIMITS.termsMax} Laufzeiten`);
  else if (!terms.every((t) => isIntIn(t, LIMITS.termMin, LIMITS.termMax))) problems.push("Laufzeiten müssen 1–120 Monate sein");
  else if (new Set(terms).size !== terms.length) problems.push("Laufzeiten doppelt");
  const nominalOk = isIntIn(row.nominalRateBp, 0, LIMITS.rateMaxBp);
  const effectiveOk = isIntIn(row.effectiveRateBp, 0, LIMITS.rateMaxBp);
  if (!nominalOk) problems.push("Sollzins fehlt");
  if (!effectiveOk) problems.push("Effektiver Jahreszins fehlt");
  if (nominalOk && effectiveOk && row.effectiveRateBp! < impliedEffectiveRateBp(row.nominalRateBp!)) {
    problems.push("Effektiver Jahreszins kann nicht unter dem Wert liegen, der sich aus dem Sollzins ergibt");
  }
  if (!row.legalText?.trim()) problems.push("Pflichttext fehlt");
  else if (row.legalText.length > LIMITS.legalTextMax) problems.push("Pflichttext ist zu lang");
  return problems;
}

/** Nur eine eingeschaltete und vollständige Konfiguration geht an den Rechner. */
export function activeFinancing(row: FinancingRow | null | undefined): FinancingConfig | null {
  if (!row?.enabled || financingProblems(row).length > 0) return null;
  return {
    provider: row.provider!.trim(),
    url: row.url!,
    minAmountCents: row.minAmountCents!,
    termsMonths: [...row.termsMonths].sort((a, b) => a - b),
    nominalRateBp: row.nominalRateBp!,
    effectiveRateBp: row.effectiveRateBp!,
    legalText: row.legalText!.trim(),
  };
}

/** Monatsrate (Annuität) in Cent. Bei 0 % Sollzins: Betrag / Monate. */
export function monthlyRateCents(amountCents: number, months: number, nominalRateBp: number): number {
  const r = nominalRateBp / 10_000 / 12;
  if (r === 0) return Math.round(amountCents / months);
  return Math.round((amountCents * r) / (1 - Math.pow(1 + r, -months)));
}

export interface FinancingExample {
  months: number;
  monthlyCents: number;
  /** Gesamtbetrag = Monatsrate × Laufzeit */
  totalCents: number;
}

export type FinancingOffer =
  | { kind: "below-minimum"; minAmountCents: number }
  | { kind: "examples"; amountCents: number; examples: FinancingExample[] };

/** Raten für einen Betrag, oder der Hinweis auf den Mindestbetrag. */
export function financingOffer(totalEuro: number, config: FinancingConfig): FinancingOffer | null {
  const amountCents = Math.round(totalEuro * 100);
  if (amountCents <= 0) return null;
  if (amountCents < config.minAmountCents) return { kind: "below-minimum", minAmountCents: config.minAmountCents };
  return {
    kind: "examples",
    amountCents,
    examples: config.termsMonths.map((months) => {
      const monthlyCents = monthlyRateCents(amountCents, months, config.nominalRateBp);
      return { months, monthlyCents, totalCents: monthlyCents * months };
    }),
  };
}

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
export const formatCents = (cents: number) => euro.format(cents / 100);
export const formatRateBp = (bp: number) =>
  `${(bp / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;

/** Pflichtangaben-Zeile, identisch in Rechner und PDF. */
export function financingTermsLine(config: FinancingConfig, amountCents: number): string {
  return (
    `Nettodarlehensbetrag ${formatCents(amountCents)}, gebundener Sollzins ${formatRateBp(config.nominalRateBp)} p. a., ` +
    `effektiver Jahreszins ${formatRateBp(config.effectiveRateBp)}. Anbieter: ${config.provider}.`
  );
}

/** Eingaben aus dem Formular ("9,90", "500") in bp/Cent; leer → null. */
export function parseDecimalToHundredths(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) : null;
  if (typeof input !== "string" || !input.trim()) return null;
  const raw = input.trim().replace(/\s|€|%/g, "");
  // Mit Komma: Punkte sind Tausendertrennzeichen ("1.250,50"); ohne Komma ist der Punkt das Dezimalzeichen ("9.9").
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(parseFloat(normalized) * 100);
}
