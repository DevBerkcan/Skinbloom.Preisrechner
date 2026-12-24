/**
 * Rechenkern (Phase 2): eine einzige, reine Funktion in Cent – ohne UI-, Datenbank- oder
 * Framework-Abhängigkeit. Browser (Live-Anzeige) und Server (Speichern, Versenden) rufen
 * beide `calculateQuote` auf; der Server rechnet immer selbst und vertraut keinem Client-Betrag.
 *
 * Alle Beträge sind ganze Cent, Rabatte ganze Basispunkte (1 % = 100 bp).
 */

export type Tier = "Area1" | "Area3" | "Area5";

/**
 * Preisarten (Phase 4). Pakete bleiben über `isPackage` gekennzeichnet.
 * - tiered: Staffel (bisheriges Verhalten) – zählt für die Staffel
 * - fixed: Festpreis – zählt nicht für die Staffel
 * - quantity: Menge × Preis je Einheit (m², Stunde, Stück, km …)
 * - surcharge: Zuschlag – Prozent der übrigen einmaligen Leistungen oder fester Betrag
 */
export const PRICE_TYPES = ["tiered", "fixed", "quantity", "surcharge"] as const;
export type PriceType = (typeof PRICE_TYPES)[number];
export const isPriceType = (v: unknown): v is PriceType => typeof v === "string" && (PRICE_TYPES as readonly string[]).includes(v);

export const INTERVALS = ["week", "month", "quarter", "year"] as const;
export type Interval = (typeof INTERVALS)[number];
export const isInterval = (v: unknown): v is Interval => typeof v === "string" && (INTERVALS as readonly string[]).includes(v);

/** Wiederkehrend sind nur Festpreis und Menge × Einheit. */
export const canRecur = (t: PriceType) => t === "fixed" || t === "quantity";

/** Eine wählbare Leistung, wie sie in die Rechnung eingeht. */
export interface QuoteService {
  id: string;
  name: string;
  /** Kategorie / Behandlungsart – für Anzeige und (optional) Staffel je Kategorie */
  category: string;
  /** Pakete haben einen Festpreis und zählen nicht für die Staffel. */
  isPackage: boolean;
  /** Einzelpreis; bei Menge × Einheit der Preis je Einheit; beim festen Zuschlag der Betrag */
  singleCents: number;
  tier3Cents: number | null;
  tier5Cents: number | null;
  // --- Phase 4, alle optional: fehlen sie, gilt das bisherige Verhalten (Staffel) ---
  priceType?: PriceType;
  /** Gewählte Menge (nur quantity), bis zu drei Nachkommastellen */
  quantity?: number;
  unit?: string | null;
  /** Zuschlag in Basispunkten (nur surcharge); null = fester Betrag `singleCents` */
  surchargeBp?: number | null;
  /** Mindestpreis der Zeile */
  minCents?: number | null;
  /** Wiederkehrend (nur fixed und quantity) */
  interval?: Interval | null;
  /** Preis gilt "ab" */
  priceFrom?: boolean;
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
  // --- nur gesetzt, wenn abweichend vom Standard (Staffel/Paket bleiben wie bisher) ---
  priceType?: Exclude<PriceType, "tiered">;
  quantity?: number;
  unit?: string;
  /** Preis je Einheit (quantity) */
  unitPriceCents?: number;
  /** Zuschlag in Basispunkten (prozentualer Zuschlag) */
  surchargeBp?: number;
  /** Mindestpreis hat gegriffen */
  minApplied?: true;
  interval?: Interval;
  priceFrom?: true;
}

/** Wiederkehrende Summe je Intervall (z. B. monatlich). Rabatt gilt wie bei den einmaligen Leistungen. */
export interface RecurringTotal {
  interval: Interval;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
}

export interface Quote {
  rules: QuoteRules;
  lines: QuoteLine[];
  /** Summe aller Einzelpreise ohne Staffel und Rabatt (nur einmalige Leistungen) */
  singleTotalCents: number;
  /** Summe mit Staffel, vor Rabatt (nur einmalige Leistungen) */
  subtotalCents: number;
  discountBp: number;
  discountCents: number;
  totalCents: number;
  /** Wiederkehrende Leistungen, getrennt je Intervall; leer = keine */
  recurring: RecurringTotal[];
  /** Mindestens ein Preis gilt "ab" → Gesamtbetrag ist ein "ab"-Betrag */
  priceFrom: boolean;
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
  const n = a * b * 2 + c;
  if (n <= Number.MAX_SAFE_INTEGER) return Math.floor(n / (2 * c));
  return Number((BigInt(a) * BigInt(b) * BigInt(2) + BigInt(c)) / (BigInt(2) * BigInt(c)));
}

/** Menge → Tausendstel (ganzzahlig). Ungültige Mengen gelten als 1. */
export function quantityMilli(q: number | undefined): number {
  return typeof q === "number" && Number.isFinite(q) && q > 0 ? Math.round(Number((q * 1000).toFixed(3))) : 1000;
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

const typeOf = (s: QuoteService): PriceType => s.priceType ?? "tiered";
/** Zählt für die Staffel: Staffel-Leistungen, keine Pakete. */
export const countsForTier = (s: QuoteService) => !s.isPackage && typeOf(s) === "tiered";

/** Staffelstufe je Leistung – abhängig davon, ob über alle oder je Kategorie gezählt wird. */
export function tiersFor(services: QuoteService[], rules: QuoteRules = DEFAULT_RULES): Tier[] {
  const counted = services.filter(countsForTier);
  if (rules.tierScope === "all") {
    const tier = tierForCount(counted.length, rules);
    return services.map((s) => (countsForTier(s) ? tier : "Area1"));
  }
  const perCategory = new Map<string, number>();
  for (const s of counted) perCategory.set(s.category, (perCategory.get(s.category) ?? 0) + 1);
  return services.map((s) => (countsForTier(s) ? tierForCount(perCategory.get(s.category) ?? 0, rules) : "Area1"));
}

const recurs = (s: QuoteService): Interval | null =>
  !s.isPackage && canRecur(typeOf(s)) && s.interval && isInterval(s.interval) ? s.interval : null;

/**
 * Die Rechenfunktion. Reihenfolge der Zeilen = Reihenfolge der Auswahl.
 *
 * Ablauf: Staffelstufe bestimmen → Zeilenpreise (Staffel, Paket, Festpreis, Menge × Einheit)
 * → Zuschläge auf die übrigen einmaligen Zeilen → Mindestpreise → Summen (einmalig und je
 * Intervall) → Rabatt. Ohne Phase-4-Angaben ist das Ergebnis identisch mit dem bisherigen Kern.
 *
 * @param discountPercent 0–100 (sonst RangeError – Eingaben vorher prüfen)
 */
export function calculateQuote(
  services: QuoteService[],
  discountPercent = 0,
  rules: QuoteRules = DEFAULT_RULES
): Quote {
  const discountBp = percentToBp(discountPercent);
  const tiers = tiersFor(services, rules);
  const withMin = (cents: number, s: QuoteService): [number, boolean] =>
    validCents(s.minCents) && cents < s.minCents ? [s.minCents, true] : [cents, false];

  const lines: QuoteLine[] = services.map((s, i) => {
    const type = s.isPackage ? "tiered" : typeOf(s);
    const single = Math.max(0, s.singleCents);
    const base: QuoteLine = {
      serviceId: s.id,
      name: s.name,
      category: s.category,
      isPackage: s.isPackage,
      tier: tiers[i],
      singleCents: single,
      unitCents: 0,
    };
    let cents: number;
    if (type === "tiered") cents = unitCents(s, tiers[i], rules);
    else if (type === "quantity") {
      const milli = quantityMilli(s.quantity);
      cents = mulDivRound(single, milli, 1000);
      base.priceType = "quantity";
      base.quantity = milli / 1000;
      if (s.unit) base.unit = s.unit;
      base.unitPriceCents = single;
    } else if (type === "surcharge") {
      cents = 0; // folgt unten, wenn die Basis feststeht
      base.priceType = "surcharge";
      if (typeof s.surchargeBp === "number" && Number.isInteger(s.surchargeBp) && s.surchargeBp > 0) base.surchargeBp = s.surchargeBp;
    } else {
      cents = single;
      base.priceType = "fixed";
    }
    const interval = recurs(s);
    if (interval) base.interval = interval;
    if (s.priceFrom) base.priceFrom = true;
    if (type !== "surcharge") {
      const [c, applied] = withMin(cents, s);
      base.unitCents = c;
      if (applied) base.minApplied = true;
      // Ohne Staffel gibt es keine Ersparnis: Einzelpreis = berechneter Preis
      if (base.priceType) base.singleCents = c;
    }
    return base;
  });

  // Zuschläge: Basis = alle einmaligen Zeilen außer Zuschlägen
  const surchargeBase = lines.reduce((sum, l) => (l.priceType === "surcharge" || l.interval ? sum : sum + l.unitCents), 0);
  services.forEach((s, i) => {
    const l = lines[i];
    if (l.priceType !== "surcharge") return;
    const raw = l.surchargeBp !== undefined ? mulDivRound(surchargeBase, l.surchargeBp, 10_000) : Math.max(0, s.singleCents);
    const [c, applied] = withMin(raw, s);
    l.unitCents = c;
    l.singleCents = c;
    if (applied) l.minApplied = true;
  });

  const once = lines.filter((l) => !l.interval);
  const subtotalCents = once.reduce((sum, l) => sum + l.unitCents, 0);
  const singleTotalCents = once.reduce((sum, l) => sum + l.singleCents, 0);
  const discountCents = mulDivRound(subtotalCents, discountBp, 10_000);

  const recurring: RecurringTotal[] = INTERVALS.flatMap((interval) => {
    const group = lines.filter((l) => l.interval === interval);
    if (group.length === 0) return [];
    const sub = group.reduce((sum, l) => sum + l.unitCents, 0);
    const disc = mulDivRound(sub, discountBp, 10_000);
    return [{ interval, subtotalCents: sub, discountCents: disc, totalCents: sub - disc }];
  });

  return {
    rules: { ...rules },
    lines,
    singleTotalCents,
    subtotalCents,
    discountBp,
    discountCents,
    totalCents: subtotalCents - discountCents,
    recurring,
    priceFrom: lines.some((l) => l.priceFrom === true),
  };
}

/** Felder einer Leistung in Euro, wie sie in DB und Rechner-Daten stehen. */
export interface EuroService {
  id: string;
  name: string;
  category: string;
  isPackage?: boolean;
  priceSingle: number;
  priceArea3?: number | null;
  priceArea5?: number | null;
  priceType?: string | null;
  unit?: string | null;
  surchargePercent?: number | null;
  minPrice?: number | null;
  recurringInterval?: string | null;
  priceFrom?: boolean | null;
}

/** Euro-Preise (wie in DB und Rechner-Daten) in eine Kern-Leistung umwandeln. */
export function quoteServiceFromEuro(s: EuroService, quantity?: number): QuoteService {
  const opt = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? toCents(v) : null);
  const out: QuoteService = {
    id: s.id,
    name: s.name,
    category: s.category,
    isPackage: Boolean(s.isPackage),
    singleCents: Number.isFinite(s.priceSingle) && s.priceSingle > 0 ? toCents(s.priceSingle) : 0,
    tier3Cents: opt(s.priceArea3),
    tier5Cents: opt(s.priceArea5),
  };
  if (!out.isPackage && isPriceType(s.priceType) && s.priceType !== "tiered") out.priceType = s.priceType;
  if (out.priceType === "quantity") {
    out.quantity = quantity;
    if (s.unit) out.unit = s.unit;
  }
  if (out.priceType === "surcharge" && typeof s.surchargePercent === "number" && s.surchargePercent > 0 && s.surchargePercent <= 1000) {
    out.surchargeBp = Math.round(Number((s.surchargePercent * 100).toFixed(4)));
  }
  const min = opt(s.minPrice);
  if (min !== null) out.minCents = min;
  if (out.priceType && canRecur(out.priceType) && isInterval(s.recurringInterval)) out.interval = s.recurringInterval;
  if (s.priceFrom) out.priceFrom = true;
  return out;
}

/** Regeln eines Mandanten (Staffelgrenzen), sonst Standard. */
export function rulesFor(t: { tier3At?: number | null; tier5At?: number | null } | null | undefined): QuoteRules {
  const a = t?.tier3At;
  const b = t?.tier5At;
  if (Number.isInteger(a) && Number.isInteger(b) && (a as number) >= 2 && (b as number) > (a as number)) {
    return { ...DEFAULT_RULES, tier3At: a as number, tier5At: b as number };
  }
  return { ...DEFAULT_RULES };
}
