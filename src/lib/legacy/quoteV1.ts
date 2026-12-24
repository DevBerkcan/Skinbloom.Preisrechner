/**
 * EINGEFRORENE REFERENZ – nicht ändern.
 * Rechenkern vor Phase 4 (Stand Phase 2/3), unverändert kopiert. Dient ausschließlich dem
 * automatischen Nachweis, dass bestehende Mandanten nach der Migration identische Summen liefern
 * (src/lib/totalsProof.ts, tests/identical-totals.test.ts).
 */
/**
 * Rechenkern (Phase 2): eine einzige, reine Funktion in Cent – ohne UI-, Datenbank- oder
 * Framework-Abhängigkeit. Browser (Live-Anzeige) und Server (Speichern, Versenden) rufen
 * beide `calculateQuote` auf; der Server rechnet immer selbst und vertraut keinem Client-Betrag.
 *
 * Alle Beträge sind ganze Cent, Rabatte ganze Basispunkte (1 % = 100 bp).
 */

export type Tier = "Area1" | "Area3" | "Area5";

/** Eine wählbare Leistung, wie sie in die Rechnung eingeht. */
export interface QuoteService {
  id: string;
  name: string;
  /** Kategorie / Behandlungsart – für Anzeige und (optional) Staffel je Kategorie */
  category: string;
  /** Pakete haben einen Festpreis und zählen nicht für die Staffel. */
  isPackage: boolean;
  singleCents: number;
  tier3Cents: number | null;
  tier5Cents: number | null;
}

/**
 * Regeln, mit denen gerechnet wurde. Werden mit jedem Angebot eingefroren, damit alte
 * Angebote auch nach einer Regeländerung nachvollziehbar bleiben.
 */
export interface QuoteRules {
  version: 1;
  /** Ab so vielen Arealen gilt "ab 3" bzw. "ab 5". */
  tier3At: number;
  tier5At: number;
  /**
   * "all": Areale aller Kategorien zählen zusammen (heutiges Verhalten).
   * "category": jede Kategorie erreicht ihre Staffel für sich. (ENTSCHEIDUNG 1.4 offen)
   */
  tierScope: "all" | "category";
  /**
   * Fehlt in Stufe "ab 5" der Preis: "single" = Einzelpreis (heutiges Verhalten),
   * "tier3" = Preis "ab 3", sonst Einzelpreis. (ENTSCHEIDUNG 1.4 offen)
   */
  tier5Fallback: "single" | "tier3";
}

/** Heutiges, unverändertes Verhalten. */
export const DEFAULT_RULES: QuoteRules = Object.freeze({
  version: 1,
  tier3At: 3,
  tier5At: 5,
  tierScope: "all",
  tier5Fallback: "single",
});

export interface QuoteLine {
  serviceId: string;
  name: string;
  category: string;
  isPackage: boolean;
  tier: Tier;
  /** Einzelpreis (für "Du sparst" und das Angebot) */
  singleCents: number;
  /** tatsächlich berechneter Preis dieser Zeile */
  unitCents: number;
}

export interface Quote {
  rules: QuoteRules;
  lines: QuoteLine[];
  /** Summe aller Einzelpreise ohne Staffel und Rabatt */
  singleTotalCents: number;
  /** Summe mit Staffel, vor Rabatt */
  subtotalCents: number;
  discountBp: number;
  discountCents: number;
  totalCents: number;
}

// --------------------------------------------------------------- Umrechnung

/**
 * Euro (Gleitkomma aus DB/Formular) → ganze Cent. Rundet auf die gemeinte Dezimalstelle:
 * 19.99 → 1999, 1.005 → 101 (nicht 100 wegen 100.49999…).
 */
export function toCents(euro: number): number {
  if (!Number.isFinite(euro)) throw new RangeError(`Ungültiger Betrag: ${euro}`);
  return Math.round(Number((euro * 100).toFixed(4)));
}

export const fromCents = (cents: number) => cents / 100;

/** Prozent (0–100, bis zu zwei Nachkommastellen) → Basispunkte. */
export function percentToBp(percent: number): number {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
    throw new RangeError("Rabatt muss zwischen 0 und 100 % liegen");
  }
  return Math.round(Number((percent * 100).toFixed(4)));
}

/** a × b / c, kaufmännisch gerundet (halbe Cent aufwärts), nur ganze Zahlen ≥ 0. */
function mulDivRound(a: number, b: number, c: number): number {
  return Math.floor((a * b * 2 + c) / (2 * c));
}

// ----------------------------------------------------------------- Rechnung

const validCents = (v: number | null | undefined): v is number => typeof v === "number" && Number.isInteger(v) && v > 0;

export function tierForCount(count: number, rules: QuoteRules = DEFAULT_RULES): Tier {
  return count >= rules.tier5At ? "Area5" : count >= rules.tier3At ? "Area3" : "Area1";
}

/** Preis einer Leistung in einer Stufe. Fehlt der Staffelpreis, gilt der Einzelpreis. */
export function unitCents(s: QuoteService, tier: Tier, rules: QuoteRules = DEFAULT_RULES): number {
  const single = Math.max(0, s.singleCents);
  if (s.isPackage) return single;
  if (tier === "Area5") {
    if (validCents(s.tier5Cents)) return s.tier5Cents;
    if (rules.tier5Fallback === "tier3" && validCents(s.tier3Cents)) return s.tier3Cents;
    return single;
  }
  if (tier === "Area3") return validCents(s.tier3Cents) ? s.tier3Cents : single;
  return single;
}

/** Staffelstufe je Leistung – abhängig davon, ob über alle oder je Kategorie gezählt wird. */
export function tiersFor(services: QuoteService[], rules: QuoteRules = DEFAULT_RULES): Tier[] {
  const counted = services.filter((s) => !s.isPackage);
  if (rules.tierScope === "all") {
    const tier = tierForCount(counted.length, rules);
    return services.map((s) => (s.isPackage ? "Area1" : tier));
  }
  const perCategory = new Map<string, number>();
  for (const s of counted) perCategory.set(s.category, (perCategory.get(s.category) ?? 0) + 1);
  return services.map((s) => (s.isPackage ? "Area1" : tierForCount(perCategory.get(s.category) ?? 0, rules)));
}

/**
 * Die Rechenfunktion. Reihenfolge der Zeilen = Reihenfolge der Auswahl.
 * @param discountPercent 0–100 (sonst RangeError – Eingaben vorher prüfen)
 */
export function calculateQuote(
  services: QuoteService[],
  discountPercent = 0,
  rules: QuoteRules = DEFAULT_RULES
): Quote {
  const discountBp = percentToBp(discountPercent);
  const tiers = tiersFor(services, rules);
  const lines: QuoteLine[] = services.map((s, i) => ({
    serviceId: s.id,
    name: s.name,
    category: s.category,
    isPackage: s.isPackage,
    tier: tiers[i],
    singleCents: Math.max(0, s.singleCents),
    unitCents: unitCents(s, tiers[i], rules),
  }));
  const subtotalCents = lines.reduce((sum, l) => sum + l.unitCents, 0);
  const singleTotalCents = lines.reduce((sum, l) => sum + l.singleCents, 0);
  const discountCents = mulDivRound(subtotalCents, discountBp, 10_000);
  return {
    rules: { ...rules },
    lines,
    singleTotalCents,
    subtotalCents,
    discountBp,
    discountCents,
    totalCents: subtotalCents - discountCents,
  };
}

/** Euro-Preise (wie in DB und Rechner-Daten) in eine Kern-Leistung umwandeln. */
export function quoteServiceFromEuro(s: {
  id: string;
  name: string;
  category: string;
  isPackage?: boolean;
  priceSingle: number;
  priceArea3?: number | null;
  priceArea5?: number | null;
}): QuoteService {
  const opt = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? toCents(v) : null);
  return {
    id: s.id,
    name: s.name,
    category: s.category,
    isPackage: Boolean(s.isPackage),
    singleCents: Number.isFinite(s.priceSingle) && s.priceSingle > 0 ? toCents(s.priceSingle) : 0,
    tier3Cents: opt(s.priceArea3),
    tier5Cents: opt(s.priceArea5),
  };
}
