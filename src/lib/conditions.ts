/**
 * Bedingungen zwischen Leistungen (rein, Browser und Server).
 *
 * - requires: A erfordert B. Wer A wählt, bekommt B automatisch dazu; wird B abgewählt, fällt A weg.
 *   Mehrere "erfordert" gelten alle zugleich (UND).
 * - excludes: A und B schließen sich aus (gilt in beide Richtungen). Wer A wählt, verliert B.
 * - showIf: A ist nur sichtbar und wählbar, wenn mindestens eines seiner Ziele gewählt ist (ODER).
 *   Wird das letzte Ziel abgewählt, fällt A weg.
 *
 * Der Server prüft jede Auswahl mit `selectionError` – der Browser hilft nur beim Bedienen.
 */

export const CONDITION_KINDS = ["requires", "excludes", "showIf"] as const;
export type ConditionKind = (typeof CONDITION_KINDS)[number];
export const isConditionKind = (v: unknown): v is ConditionKind =>
  typeof v === "string" && (CONDITION_KINDS as readonly string[]).includes(v);

export const CONDITION_LABELS: Record<ConditionKind, string> = {
  requires: "Erfordert",
  excludes: "Schließt aus",
  showIf: "Nur sichtbar, wenn gewählt",
};

export interface Condition {
  kind: ConditionKind;
  serviceId: string;
  targetId: string;
}

export const MAX_CONDITIONS_PER_SERVICE = 50;

export interface ConditionIndex {
  requires: Map<string, Set<string>>;
  /** symmetrisch */
  excludes: Map<string, Set<string>>;
  showIf: Map<string, Set<string>>;
}

const add = (m: Map<string, Set<string>>, k: string, v: string) => {
  const s = m.get(k) ?? new Set<string>();
  s.add(v);
  m.set(k, s);
};

export function indexConditions(conditions: readonly Condition[]): ConditionIndex {
  const idx: ConditionIndex = { requires: new Map(), excludes: new Map(), showIf: new Map() };
  for (const c of conditions) {
    if (c.serviceId === c.targetId) continue;
    if (c.kind === "requires") add(idx.requires, c.serviceId, c.targetId);
    else if (c.kind === "showIf") add(idx.showIf, c.serviceId, c.targetId);
    else if (c.kind === "excludes") {
      add(idx.excludes, c.serviceId, c.targetId);
      add(idx.excludes, c.targetId, c.serviceId);
    }
  }
  return idx;
}

const asIndex = (c: readonly Condition[] | ConditionIndex): ConditionIndex =>
  Array.isArray(c) ? indexConditions(c) : (c as ConditionIndex);

/** Sichtbar/wählbar bei dieser Auswahl? */
export function isVisible(id: string, selected: ReadonlySet<string>, conditions: readonly Condition[] | ConditionIndex): boolean {
  const targets = asIndex(conditions).showIf.get(id);
  if (!targets || targets.size === 0) return true;
  for (const t of targets) if (selected.has(t)) return true;
  return false;
}

export type SelectionProblem =
  | { kind: "requires"; serviceId: string; targetId: string }
  | { kind: "excludes"; serviceId: string; targetId: string }
  | { kind: "showIf"; serviceId: string; targetIds: string[] };

/** Erstes Problem einer Auswahl oder null. */
export function selectionProblem(ids: readonly string[], conditions: readonly Condition[] | ConditionIndex): SelectionProblem | null {
  const idx = asIndex(conditions);
  const set = new Set(ids);
  for (const id of ids) {
    for (const t of idx.requires.get(id) ?? []) if (!set.has(t)) return { kind: "requires", serviceId: id, targetId: t };
    for (const t of idx.excludes.get(id) ?? []) if (set.has(t)) return { kind: "excludes", serviceId: id, targetId: t };
    if (!isVisible(id, set, idx)) return { kind: "showIf", serviceId: id, targetIds: [...(idx.showIf.get(id) ?? [])] };
  }
  return null;
}

/** Problem als deutscher Satz. */
export function describeProblem(p: SelectionProblem, nameOf: (id: string) => string): string {
  if (p.kind === "requires") return `„${nameOf(p.serviceId)}“ ist nur zusammen mit „${nameOf(p.targetId)}“ möglich`;
  if (p.kind === "excludes") return `„${nameOf(p.serviceId)}“ und „${nameOf(p.targetId)}“ sind nicht kombinierbar`;
  return `„${nameOf(p.serviceId)}“ ist nur mit ${p.targetIds.map((t) => `„${nameOf(t)}“`).join(" oder ")} wählbar`;
}

export function selectionError(
  ids: readonly string[],
  conditions: readonly Condition[] | ConditionIndex,
  nameOf: (id: string) => string = (id) => id
): string | null {
  const p = selectionProblem(ids, conditions);
  return p ? describeProblem(p, nameOf) : null;
}

/** Entfernt so lange Leistungen, deren Voraussetzungen fehlen, bis die Auswahl stabil ist. */
function pruneDependents(selection: string[], idx: ConditionIndex): string[] {
  let current = selection;
  for (let guard = 0; guard <= selection.length; guard++) {
    const set = new Set(current);
    const next = current.filter(
      (id) => [...(idx.requires.get(id) ?? [])].every((t) => set.has(t)) && isVisible(id, set, idx)
    );
    if (next.length === current.length) return next;
    current = next;
  }
  return current;
}

export interface ToggleResult {
  selection: string[];
  /** zusätzlich (automatisch) hinzugefügt */
  added: string[];
  /** automatisch entfernt */
  removed: string[];
  /** Auswahl ließ sich wegen widersprüchlicher Bedingungen nicht ändern */
  blocked?: string;
}

/**
 * Wählt `id` an oder ab und wendet die Bedingungen an.
 * @param available Leistungen, die überhaupt wählbar sind (z. B. aktuelle Dimension); fehlende Voraussetzungen blockieren.
 */
export function toggleSelection(
  selection: readonly string[],
  id: string,
  conditions: readonly Condition[] | ConditionIndex,
  available?: ReadonlySet<string>,
  nameOf: (id: string) => string = (x) => x
): ToggleResult {
  const idx = asIndex(conditions);
  const before = [...selection];
  const diff = (after: string[]): ToggleResult => {
    const b = new Set(before);
    const a = new Set(after);
    return {
      selection: after,
      added: after.filter((x) => !b.has(x) && x !== id),
      removed: before.filter((x) => !a.has(x) && x !== id),
    };
  };

  if (before.includes(id)) return diff(pruneDependents(before.filter((x) => x !== id), idx));

  if (!isVisible(id, new Set(before), idx)) {
    return { selection: before, added: [], removed: [], blocked: selectionError([id], idx, nameOf) ?? undefined };
  }

  // Hinzufügen samt (transitiv) erforderlicher Leistungen; Ausschlüsse fliegen raus.
  const toAdd: string[] = [];
  const queue = [id];
  while (queue.length > 0) {
    const x = queue.shift()!;
    if (toAdd.includes(x)) continue;
    if (available && !available.has(x)) {
      return { selection: before, added: [], removed: [], blocked: `„${nameOf(id)}“ erfordert „${nameOf(x)}“, das hier nicht wählbar ist` };
    }
    toAdd.push(x);
    for (const r of idx.requires.get(x) ?? []) if (!before.includes(r)) queue.push(r);
  }
  const excluded = new Set(toAdd.flatMap((x) => [...(idx.excludes.get(x) ?? [])]));
  if (toAdd.some((x) => excluded.has(x))) {
    return { selection: before, added: [], removed: [], blocked: selectionError(toAdd, idx, nameOf) ?? "Widersprüchliche Bedingungen" };
  }
  const kept = before.filter((x) => !excluded.has(x));
  const after = pruneDependents([...kept, ...toAdd.filter((x) => !kept.includes(x))], idx);
  const problem = selectionError(after, idx, nameOf);
  if (problem || !after.includes(id)) {
    return { selection: before, added: [], removed: [], blocked: problem ?? `„${nameOf(id)}“ ist mit der Auswahl nicht möglich` };
  }
  return diff(after);
}

/** Entfernt aus einer (z. B. gespeicherten) Auswahl alles, was die Bedingungen verletzt. */
export function sanitizeSelection(selection: readonly string[], conditions: readonly Condition[] | ConditionIndex): string[] {
  const idx = asIndex(conditions);
  let current = pruneDependents([...selection], idx);
  // Ausschlüsse: die zuerst gewählte Leistung bleibt
  const out: string[] = [];
  for (const id of current) if (![...(idx.excludes.get(id) ?? [])].some((e) => out.includes(e))) out.push(id);
  current = pruneDependents(out, idx);
  return current;
}

/**
 * Prüft Bedingungen beim Speichern (Verwaltung). Leistungen müssen zum selben Dimensionswert gehören,
 * keine Selbstbezüge, und jede Leistung muss mit ihren Voraussetzungen überhaupt wählbar sein.
 */
export function validateConditions(
  conditions: readonly Condition[],
  services: ReadonlyMap<string, { name: string; gender: string }>
): string | null {
  const name = (id: string) => services.get(id)?.name ?? id;
  const seen = new Set<string>();
  for (const c of conditions) {
    if (!isConditionKind(c.kind)) return "Unbekannte Art von Bedingung";
    const a = services.get(c.serviceId);
    const b = services.get(c.targetId);
    if (!a || !b) return "Leistung der Bedingung nicht gefunden";
    if (c.serviceId === c.targetId) return `„${a.name}“ kann sich nicht auf sich selbst beziehen`;
    if (a.gender !== b.gender) return `„${a.name}“ und „${b.name}“ gehören zu verschiedenen Auswahlwerten`;
    const pair = [c.serviceId, c.targetId].sort().join("|");
    if (c.kind === "excludes") seen.add(`x:${pair}`);
  }
  const idx = indexConditions(conditions);
  for (const c of conditions) {
    if (c.kind === "excludes") continue;
    const pair = [c.serviceId, c.targetId].sort().join("|");
    if (seen.has(`x:${pair}`)) {
      return `„${name(c.serviceId)}“ und „${name(c.targetId)}“ können sich nicht zugleich ausschließen und voraussetzen`;
    }
  }
  // Jede Leistung samt transitiver Voraussetzungen muss ausschlussfrei sein
  for (const id of new Set(conditions.map((c) => c.serviceId))) {
    const closure = new Set<string>([id]);
    const queue = [id];
    while (queue.length) {
      const x = queue.shift()!;
      for (const r of idx.requires.get(x) ?? []) if (!closure.has(r)) (closure.add(r), queue.push(r));
    }
    for (const x of closure) {
      for (const e of idx.excludes.get(x) ?? []) {
        if (closure.has(e)) return `„${name(id)}“ ist nie wählbar: Es erfordert „${name(x)}“ und „${name(e)}“, die sich ausschließen`;
      }
    }
  }
  return null;
}
