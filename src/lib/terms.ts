/**
 * Begriffe und Auswahl-Dimension je Mandant (rein, ohne Server-Abhängigkeit – auch im Browser nutzbar).
 *
 * Früher fest verdrahtet: "Frau/Mann", "Areale", "Behandlung". Jetzt kommen sie aus dem Mandanten;
 * ohne eigene Angaben gelten die bisherigen Beauty-Begriffe, damit bestehende Mandanten unverändert bleiben.
 */

export interface Terms {
  /** Eine Leistung, z. B. "Behandlung", "Leistung", "Position" */
  item: string;
  /** Mehrzahl, z. B. "Behandlungen" */
  items: string;
  /** Gruppierung, z. B. "Behandlungsart", "Kategorie", "Bereich" */
  category: string;
  /** Mehrzahl, z. B. "Behandlungsarten" */
  categories: string;
  /** Was für die Staffel gezählt wird, Einzahl, z. B. "Areal", "Raum", "Fahrzeug" */
  tierUnit: string;
  /** Mehrzahl, z. B. "Areale" */
  tierUnits: string;
}

export const DEFAULT_TERMS: Terms = Object.freeze({
  item: "Behandlung",
  items: "Behandlungen",
  category: "Behandlungsart",
  categories: "Behandlungsarten",
  tierUnit: "Areal",
  tierUnits: "Areale",
});

export const TERM_KEYS = Object.keys(DEFAULT_TERMS) as (keyof Terms)[];
export const TERM_LABELS: Record<keyof Terms, string> = {
  item: "Leistung (Einzahl)",
  items: "Leistungen (Mehrzahl)",
  category: "Kategorie (Einzahl)",
  categories: "Kategorien (Mehrzahl)",
  tierUnit: "Staffel-Einheit (Einzahl)",
  tierUnits: "Staffel-Einheit (Mehrzahl)",
};
export const MAX_TERM_LENGTH = 40;

/** Gespeicherte Begriffe (JSON) lesen; fehlende oder ungültige Einträge → Standard. */
export function termsOf(t: { terms?: unknown } | null | undefined): Terms {
  const raw = t?.terms && typeof t.terms === "object" ? (t.terms as Record<string, unknown>) : {};
  const out = { ...DEFAULT_TERMS };
  for (const k of TERM_KEYS) {
    const v = raw[k];
    if (typeof v === "string" && v.trim() !== "" && v.length <= MAX_TERM_LENGTH) out[k] = v.trim();
  }
  return out;
}

/** Eingabe prüfen; liefert die bereinigten Begriffe oder einen Fehlertext. */
export function parseTerms(input: unknown): { ok: true; value: Terms } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Begriffe ungültig" };
  const raw = input as Record<string, unknown>;
  const out = { ...DEFAULT_TERMS };
  for (const k of TERM_KEYS) {
    const v = raw[k];
    if (v === undefined) continue;
    if (typeof v !== "string" || v.trim() === "" || v.trim().length > MAX_TERM_LENGTH || /[<>]/.test(v)) {
      return { ok: false, error: `${TERM_LABELS[k]}: 1 bis ${MAX_TERM_LENGTH} Zeichen, ohne < und >` };
    }
    out[k] = v.trim();
  }
  return { ok: true, value: out };
}

// ------------------------------------------------------------------ Dimension

export interface Dimension {
  /** z. B. "Geschlecht", "Fahrzeugklasse", "Objektart" */
  label: string;
  /** z. B. ["Frau", "Mann"]; Reihenfolge = Anzeige-Reihenfolge */
  options: string[];
}

/** Wert, den Leistungen ohne Dimension tragen. */
export const NO_DIMENSION = "";

export const MAX_DIMENSION_OPTIONS = 12;
export const MAX_OPTION_LENGTH = 40;

/** Dimension eines Mandanten oder null, wenn er keine hat. */
export function dimensionOf(t: { dimensionLabel?: string | null; dimensionOptions?: string[] | null }): Dimension | null {
  const label = t.dimensionLabel?.trim();
  const options = (t.dimensionOptions ?? []).filter((o) => typeof o === "string" && o.trim() !== "");
  if (!label || options.length === 0) return null;
  return { label, options };
}

/** Erlaubte Werte für TenantService.gender bei diesem Mandanten. */
export const dimensionValues = (d: Dimension | null): string[] => (d ? d.options : [NO_DIMENSION]);

/** Eingabe für eine Dimension prüfen. null/leer = keine Dimension. */
export function parseDimension(
  input: unknown
): { ok: true; value: Dimension | null } | { ok: false; error: string } {
  if (input === null || input === undefined) return { ok: true, value: null };
  if (typeof input !== "object" || Array.isArray(input)) return { ok: false, error: "Dimension ungültig" };
  const { label, options } = input as { label?: unknown; options?: unknown };
  const l = typeof label === "string" ? label.trim() : "";
  if (l === "" && (!Array.isArray(options) || options.length === 0)) return { ok: true, value: null };
  if (l === "" || l.length > MAX_OPTION_LENGTH || /[<>]/.test(l)) {
    return { ok: false, error: `Bezeichnung der Auswahl: 1 bis ${MAX_OPTION_LENGTH} Zeichen` };
  }
  if (!Array.isArray(options) || options.length < 2) return { ok: false, error: "Mindestens zwei Werte angeben (oder keine Auswahl)" };
  if (options.length > MAX_DIMENSION_OPTIONS) return { ok: false, error: `Höchstens ${MAX_DIMENSION_OPTIONS} Werte` };
  const clean: string[] = [];
  for (const o of options) {
    const v = typeof o === "string" ? o.trim() : "";
    if (v === "" || v.length > MAX_OPTION_LENGTH || /[<>]/.test(v)) {
      return { ok: false, error: `Jeder Wert: 1 bis ${MAX_OPTION_LENGTH} Zeichen, ohne < und >` };
    }
    if (clean.some((c) => c.toLocaleLowerCase("de-DE") === v.toLocaleLowerCase("de-DE"))) {
      return { ok: false, error: `Wert „${v}“ kommt doppelt vor` };
    }
    clean.push(v);
  }
  return { ok: true, value: { label: l, options: clean } };
}

// ------------------------------------------------------------- Staffel-Texte

export interface TierConfig {
  tier3At: number;
  tier5At: number;
}
export const DEFAULT_TIERS: TierConfig = Object.freeze({ tier3At: 3, tier5At: 5 });

export function tierConfigOf(t: { tier3At?: number | null; tier5At?: number | null } | null | undefined): TierConfig {
  const a = t?.tier3At;
  const b = t?.tier5At;
  if (Number.isInteger(a) && Number.isInteger(b) && (a as number) >= 2 && (b as number) > (a as number)) {
    return { tier3At: a as number, tier5At: b as number };
  }
  return { ...DEFAULT_TIERS };
}

/** "ab 3 Areale" – Spaltenüberschrift einer Staffelstufe. */
export const tierLabel = (terms: Terms, at: number) => `ab ${at} ${at === 1 ? terms.tierUnit : terms.tierUnits}`;

/** "1 Areal" / "2 Areale" */
export const countLabel = (terms: Terms, n: number) => `${n} ${n === 1 ? terms.tierUnit : terms.tierUnits}`;

/** Alles, was die Oberfläche über Begriffe wissen muss – als ein serialisierbares Objekt. */
export interface Vocabulary {
  terms: Terms;
  dimension: Dimension | null;
  tiers: TierConfig;
}

export interface VocabularySource {
  terms?: unknown;
  dimensionLabel?: string | null;
  dimensionOptions?: string[] | null;
  tier3At?: number | null;
  tier5At?: number | null;
}

export function vocabularyOf(t: VocabularySource): Vocabulary {
  return { terms: termsOf(t), dimension: dimensionOf(t), tiers: tierConfigOf(t) };
}

export const DEFAULT_VOCABULARY: Vocabulary = {
  terms: DEFAULT_TERMS,
  dimension: { label: "Geschlecht", options: ["Frau", "Mann"] },
  tiers: DEFAULT_TIERS,
};
