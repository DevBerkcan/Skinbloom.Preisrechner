/**
 * CSV für die Preisliste – deutsches Excel-Format: Semikolon, Dezimalkomma, UTF-8 mit BOM.
 * Beim Einlesen werden auch Komma-getrennte Dateien erkannt.
 */

import { DEFAULT_VOCABULARY, tierLabel, type Vocabulary } from "@/lib/terms";

/** Spalten der Preisliste (Schlüssel). Die ersten neun entsprechen dem bisherigen Format. */
export const CSV_KEYS = [
  "id", "dimension", "category", "name", "tier5", "tier3", "single", "sortOrder", "active",
  "priceType", "unit", "quantityMin", "quantityMax", "quantityStep", "surchargePercent", "minPrice", "interval", "priceFrom",
] as const;
export type CsvKey = (typeof CSV_KEYS)[number];

/** Überschriften je Mandant – für Beauty exakt wie bisher ("Geschlecht", "Behandlungsart", "ab 5 Areale" …). */
export function csvHeaders(v: Vocabulary = DEFAULT_VOCABULARY): Record<CsvKey, string> {
  return {
    id: "ID",
    dimension: v.dimension?.label ?? "Auswahl",
    category: v.terms.category,
    name: "Name",
    tier5: tierLabel(v.terms, v.tiers.tier5At),
    tier3: tierLabel(v.terms, v.tiers.tier3At),
    single: "Einzelpreis",
    sortOrder: "Reihenfolge",
    active: "Aktiv",
    priceType: "Preisart",
    unit: "Einheit",
    quantityMin: "Menge min",
    quantityMax: "Menge max",
    quantityStep: "Schritt",
    surchargePercent: "Zuschlag %",
    minPrice: "Mindestpreis",
    interval: "Intervall",
    priceFrom: "ab-Preis",
  };
}

/** Weitere erkannte Überschriften beim Import (bisheriges Format und neutrale Namen). */
export const CSV_ALIASES: Partial<Record<CsvKey, string[]>> = {
  dimension: ["Geschlecht", "Auswahl", "Dimension"],
  category: ["Behandlungsart", "Kategorie"],
  tier5: ["ab 5 Areale", "Staffel 2", "Staffelpreis 2"],
  tier3: ["ab 3 Areale", "Staffel 1", "Staffelpreis 1"],
  single: ["Preis"],
};


/** Zellen, die Excel als Formel ausführen würde, mit ' entschärfen. */
function neutralizeFormula(v: string): string {
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

function quote(v: string): string {
  return /[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(rows: (string | number | null)[][]): string {
  const lines = rows.map((r) =>
    r.map((c) => (c === null ? "" : typeof c === "number" ? String(c).replace(".", ",") : quote(neutralizeFormula(c)))).join(";")
  );
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

/** Liest CSV (Semikolon oder Komma, Anführungszeichen, Zeilenumbrüche in Zellen). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') inQuotes = false;
      else cell += c;
    } else if (c === '"') inQuotes = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows
    .map((r) => r.map((c) => c.trim().replace(/^'(?=[=+\-@])/, "")))
    .filter((r) => r.some((c) => c !== ""));
}

/** "12,50" / "12.5" / "1.250,00" → Zahl; leer → null; ungültig → NaN. */
export function parseCsvNumber(v: string): number | null {
  const s = v.replace(/\s|€/g, "");
  if (s === "") return null;
  const normalized = s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s;
  return /^-?\d+(\.\d+)?$/.test(normalized) ? parseFloat(normalized) : NaN;
}

export function parseCsvBoolean(v: string): boolean | null {
  const s = v.trim().toLowerCase();
  if (["", "ja", "j", "1", "true", "x", "aktiv"].includes(s)) return true;
  if (["nein", "n", "0", "false", "inaktiv"].includes(s)) return false;
  return null;
}
