/**
 * Automatischer Nachweis "identische Summen" (Phase 4).
 *
 * Vergleicht für viele Auswahlen je Mandant und Dimensionswert den eingefrorenen alten Rechenkern
 * (src/lib/legacy/quoteV1.ts, Eingabe: Spalten VOR der Migration) mit dem neuen Kern (Eingabe:
 * Zeilen NACH der Migration, über dieselbe Umwandlung wie der Server). Verglichen werden alle Summen
 * und jede Zeile. Läuft in tests/identical-totals.test.ts – auf generierten Daten und optional auf
 * einer Kopie der Produktionsdatenbank.
 */
import * as legacy from "@/lib/legacy/quoteV1";
import { calculateQuote, type Quote, type QuoteRules, type QuoteService } from "@/lib/quote";

/** Spalten, die es schon vor der Migration gab. */
export interface LegacyRow {
  id: string;
  tenantId: string;
  gender: string;
  name: string;
  category: string;
  isPackage: boolean;
  priceSingle: number;
  priceArea3: number | null;
  priceArea5: number | null;
}

export interface Mismatch {
  tenantId: string;
  gender: string;
  serviceIds: string[];
  discount: number;
  field: string;
  legacy: unknown;
  current: unknown;
}

export interface ProofReport {
  tenants: number;
  groups: number;
  selections: number;
  calculations: number;
  mismatches: Mismatch[];
}

export const PROOF_DISCOUNTS = [0, 10, 12.5, 33.33, 100];

/** Deterministischer Zufall (mulberry32), damit jeder Lauf dieselben Auswahlen prüft. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Auswahlen einer Gruppe: alle einzelnen, alle Paare, alle Dreier (bis `maxTriples`, sonst Stichprobe),
 * dazu `random` zufällige größere Auswahlen (4 bis 15 Leistungen, Reihenfolge zufällig).
 */
export function selectionsFor(ids: string[], opts: { random?: number; maxTriples?: number; seed?: number } = {}): string[][] {
  const out: string[][] = [];
  const n = ids.length;
  const next = rng(opts.seed ?? 4711);
  for (let i = 0; i < n; i++) out.push([ids[i]]);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) out.push([ids[i], ids[j]]);
  const maxTriples = opts.maxTriples ?? 60_000;
  const triples = (n * (n - 1) * (n - 2)) / 6;
  if (triples <= maxTriples) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) out.push([ids[i], ids[j], ids[k]]);
  } else {
    for (let r = 0; r < maxTriples; r++) out.push(sample(ids, 3, next));
  }
  if (n >= 4) {
    for (let r = 0; r < (opts.random ?? 3000); r++) out.push(sample(ids, 4 + Math.floor(next() * Math.min(12, n - 3)), next));
  }
  return out;
}

function sample(ids: string[], k: number, next: () => number): string[] {
  const pool = [...ids];
  const out: string[] = [];
  while (out.length < k && pool.length > 0) out.push(pool.splice(Math.floor(next() * pool.length), 1)[0]);
  return out;
}

const LINE_FIELDS = ["serviceId", "name", "category", "isPackage", "tier", "singleCents", "unitCents"] as const;
const TOTAL_FIELDS = ["singleTotalCents", "subtotalCents", "discountBp", "discountCents", "totalCents"] as const;

/** Vergleicht zwei Ergebnisse; liefert die abweichenden Felder. */
export function diffQuotes(old: legacy.Quote, cur: Quote): { field: string; legacy: unknown; current: unknown }[] {
  const out: { field: string; legacy: unknown; current: unknown }[] = [];
  for (const f of TOTAL_FIELDS) if (old[f] !== cur[f]) out.push({ field: f, legacy: old[f], current: cur[f] });
  if (JSON.stringify(old.rules) !== JSON.stringify(cur.rules)) out.push({ field: "rules", legacy: old.rules, current: cur.rules });
  if (old.lines.length !== cur.lines.length) out.push({ field: "lines.length", legacy: old.lines.length, current: cur.lines.length });
  old.lines.forEach((l, i) => {
    const c = cur.lines[i];
    if (!c) return;
    for (const f of LINE_FIELDS) if (l[f] !== c[f]) out.push({ field: `lines[${i}].${f}`, legacy: l[f], current: c[f] });
    const extra = Object.keys(c).filter((k) => !(LINE_FIELDS as readonly string[]).includes(k));
    if (extra.length) out.push({ field: `lines[${i}] zusätzliche Felder`, legacy: [], current: extra });
  });
  if (cur.recurring.length !== 0) out.push({ field: "recurring", legacy: [], current: cur.recurring });
  if (cur.priceFrom !== false) out.push({ field: "priceFrom", legacy: false, current: cur.priceFrom });
  return out;
}

/**
 * Prüft alle Gruppen (Mandant × Dimensionswert).
 * @param current Kern-Leistung nach der Migration je ID (über die Server-Umwandlung erzeugt)
 * @param rulesOf Regeln je Mandant nach der Migration
 * @param extra zusätzliche Auswahlen (z. B. aus gespeicherten Angeboten), je Mandant
 */
export function proveIdenticalTotals(
  rows: LegacyRow[],
  current: Map<string, QuoteService>,
  rulesOf: (tenantId: string) => QuoteRules,
  opts: { extra?: Map<string, string[][]>; random?: number; maxTriples?: number; maxMismatches?: number } = {}
): ProofReport {
  const report: ProofReport = { tenants: 0, groups: 0, selections: 0, calculations: 0, mismatches: [] };
  const groups = new Map<string, LegacyRow[]>();
  for (const r of rows) {
    const key = `${r.tenantId}\u0000${r.gender}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  report.tenants = new Set(rows.map((r) => r.tenantId)).size;
  const legacyById = new Map(rows.map((r) => [r.id, legacy.quoteServiceFromEuro(r)]));

  for (const group of groups.values()) {
    report.groups++;
    const { tenantId, gender } = group[0];
    const ids = group.map((r) => r.id);
    const inGroup = new Set(ids);
    const extra = (opts.extra?.get(tenantId) ?? []).filter((sel) => sel.length > 0 && sel.every((id) => inGroup.has(id)));
    const rules = rulesOf(tenantId);
    const all = [...selectionsFor(ids, { random: opts.random, maxTriples: opts.maxTriples, seed: ids.length }), ...extra];
    all.forEach((sel, i) => {
      report.selections++;
      for (const discount of new Set([0, PROOF_DISCOUNTS[i % PROOF_DISCOUNTS.length]])) {
        report.calculations++;
        const old = legacy.calculateQuote(sel.map((id) => legacyById.get(id)!), discount, legacy.DEFAULT_RULES);
        const missing = sel.find((id) => !current.has(id));
        if (missing) {
          report.mismatches.push({ tenantId, gender, serviceIds: sel, discount, field: "Leistung fehlt nach Migration", legacy: missing, current: null });
          continue;
        }
        const cur = calculateQuote(sel.map((id) => current.get(id)!), discount, rules);
        for (const d of diffQuotes(old, cur)) {
          if (report.mismatches.length < (opts.maxMismatches ?? 50)) report.mismatches.push({ tenantId, gender, serviceIds: sel, discount, ...d });
        }
      }
    });
  }
  return report;
}
