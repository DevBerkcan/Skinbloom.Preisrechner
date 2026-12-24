/**
 * Gesammeltes Speichern, CSV-Export und CSV-Import der Preisliste.
 * Liegt außerhalb der Route-Dateien, weil diese keine weiteren Exporte haben dürfen.
 */
import prisma from "@/lib/prisma";
import { CSV_ALIASES, CSV_KEYS, csvHeaders, parseCsv, parseCsvBoolean, parseCsvNumber, toCsv, type CsvKey } from "@/lib/csv";
import { plausibilityWarnings, type PlausibilityWarning, type PriceRow } from "@/lib/plausibility";
import { MAX_PRICE, parsePricingFields, pricingOf, touchesPrice, type PricingFields } from "@/lib/serviceFields";
import { INTERVALS, PRICE_TYPES, type Interval, type PriceType } from "@/lib/quote";
import { INTERVAL_ADJECTIVE } from "@/lib/lineText";
import { dimensionValues, tierLabel, vocabularyOf, type Vocabulary } from "@/lib/terms";

export { MAX_PRICE } from "@/lib/serviceFields";
export const MAX_IMPORT_ROWS = 2000;
export const MAX_NAME_LENGTH = 200;

export interface ServiceChange extends Partial<PricingFields> {
  id: string;
  name?: string;
  priceArea5?: number | null;
  priceArea3?: number | null;
  priceSingle?: number;
  sortOrder?: number;
  isActive?: boolean;
  /** nur false: Beispielpreis bestätigen */
  isExample?: false;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const isPrice = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_PRICE;

/** Prüft eine einzelne Änderung aus dem gesammelten Speichern (ohne Phase-4-Felder). Unbekannte Felder werden ignoriert. */
export function validateChange(raw: unknown): Result<ServiceChange> {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Ungültige Änderung" };
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || r.id === "") return { ok: false, error: "Service ID fehlt" };
  const out: ServiceChange = { id: r.id };

  if (r.name !== undefined) {
    if (typeof r.name !== "string" || r.name.trim() === "" || r.name.length > MAX_NAME_LENGTH) {
      return { ok: false, error: "Name darf nicht leer sein" };
    }
    out.name = r.name.trim();
  }
  if (r.priceSingle !== undefined) {
    if (!isPrice(r.priceSingle)) return { ok: false, error: "Einzelpreis muss eine Zahl zwischen 0 und 1.000.000 sein" };
    out.priceSingle = r.priceSingle;
  }
  for (const key of ["priceArea5", "priceArea3"] as const) {
    if (r[key] === undefined) continue;
    if (r[key] === null) out[key] = null;
    else if (isPrice(r[key])) out[key] = (r[key] as number) > 0 ? (r[key] as number) : null;
    else return { ok: false, error: "Staffelpreise müssen leer oder eine Zahl zwischen 0 und 1.000.000 sein" };
  }
  if (r.sortOrder !== undefined) {
    if (!Number.isInteger(r.sortOrder) || (r.sortOrder as number) < 0 || (r.sortOrder as number) > 1_000_000) {
      return { ok: false, error: "Reihenfolge muss eine ganze Zahl ab 0 sein" };
    }
    out.sortOrder = r.sortOrder as number;
  }
  if (r.isActive !== undefined) {
    if (typeof r.isActive !== "boolean") return { ok: false, error: "Aktiv muss ja oder nein sein" };
    out.isActive = r.isActive;
  }
  if (r.isExample !== undefined) {
    if (r.isExample !== false) return { ok: false, error: "Beispielpreis kann nur bestätigt werden" };
    out.isExample = false;
  }
  return { ok: true, value: out };
}

export const serviceInclude = {
  serviceType: true,
  packageItems: { select: { serviceId: true } },
  conditions: { select: { kind: true, targetId: true } },
} as const;

async function loadServices(tenantId: string) {
  return prisma.tenantService.findMany({
    where: { tenantId },
    include: serviceInclude,
    orderBy: [{ gender: "asc" }, { serviceType: { sortOrder: "asc" } }, { sortOrder: "asc" }, { name: "asc" }],
  });
}

type LoadedService = Awaited<ReturnType<typeof loadServices>>[number];

export function toPriceRow(s: LoadedService): PriceRow {
  return {
    id: s.id,
    gender: s.gender,
    serviceTypeId: s.serviceTypeId,
    name: s.name,
    priceArea5: s.priceArea5,
    priceArea3: s.priceArea3,
    priceSingle: s.priceSingle,
    isPackage: s.isPackage,
    sessions: s.sessions,
    itemIds: s.packageItems.map((i) => i.serviceId),
    priceType: s.priceType,
  };
}

async function vocabularyFor(tenantId: string): Promise<Vocabulary> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId } });
  return vocabularyOf(t ?? {});
}

/** Beschriftung der Staffelstufen für Plausibilitätshinweise (Beauty: wie bisher "ab 3 Arealen"). */
export function warningLabels(v: Vocabulary) {
  const legacy = v.terms.tierUnits === "Areale";
  const label = (n: number) => (legacy ? `ab ${n} Arealen` : tierLabel(v.terms, n));
  return { tier3: label(v.tiers.tier3At), tier5: label(v.tiers.tier5At) };
}

export async function tenantWarnings(tenantId: string): Promise<PlausibilityWarning[]> {
  const [services, vocab] = await Promise.all([loadServices(tenantId), vocabularyFor(tenantId)]);
  return plausibilityWarnings(services.map(toPriceRow), warningLabels(vocab));
}

/** Speichert mehrere Änderungen in einer Transaktion – alles oder nichts. */
export async function saveChanges(tenantId: string, rawChanges: unknown) {
  if (!Array.isArray(rawChanges) || rawChanges.length === 0) return { ok: false as const, error: "Keine Änderungen übergeben" };
  if (rawChanges.length > MAX_IMPORT_ROWS) return { ok: false as const, error: "Zu viele Änderungen auf einmal" };

  const changes: ServiceChange[] = [];
  for (const raw of rawChanges) {
    const v = validateChange(raw);
    if (!v.ok) return v;
    changes.push(v.value);
  }
  const ids = [...new Set(changes.map((c) => c.id))];
  if (ids.length !== changes.length) return { ok: false as const, error: "Eine Leistung kommt mehrfach vor" };
  const existing = await prisma.tenantService.findMany({ where: { id: { in: ids }, tenantId } });
  if (existing.length !== ids.length) return { ok: false as const, error: "Service nicht gefunden" };
  const byId = new Map(existing.map((e) => [e.id, e]));

  const updates: { id: string; data: Record<string, unknown> }[] = [];
  for (const [i, change] of changes.entries()) {
    const old = byId.get(change.id)!;
    const pricing = parsePricingFields(rawChanges[i] as Record<string, unknown>, pricingOf(old));
    if (!pricing.ok) return { ok: false as const, error: `${old.name}: ${pricing.error}` };
    const { id, isExample, ...data } = { ...change, ...pricing.value };
    const confirm = old.isExample && (isExample === false || touchesPrice(data, old));
    updates.push({ id, data: { ...data, ...(confirm ? { isExample: false } : {}) } });
  }

  await prisma.$transaction(updates.map(({ id, data }) => prisma.tenantService.update({ where: { id }, data })));
  const [services, vocab] = await Promise.all([loadServices(tenantId), vocabularyFor(tenantId)]);
  return { ok: true as const, services, warnings: plausibilityWarnings(services.map(toPriceRow), warningLabels(vocab)) };
}

// ---------------------------------------------------------------- CSV-Export

export const PRICE_TYPE_CSV: Record<PriceType, string> = { tiered: "Staffel", fixed: "Festpreis", quantity: "Menge", surcharge: "Zuschlag" };

export async function exportCsv(tenantId: string): Promise<string> {
  const [services, vocab] = await Promise.all([loadServices(tenantId), vocabularyFor(tenantId)]);
  const headers = csvHeaders(vocab);
  return toCsv([
    CSV_KEYS.map((k) => headers[k]),
    ...services.map((s) => [
      s.id,
      s.gender,
      s.serviceType.name,
      s.name,
      s.priceArea5,
      s.priceArea3,
      s.priceSingle,
      s.sortOrder,
      s.isActive ? "ja" : "nein",
      s.isPackage ? "Paket" : PRICE_TYPE_CSV[(PRICE_TYPES as readonly string[]).includes(s.priceType) ? (s.priceType as PriceType) : "tiered"],
      s.unit,
      s.quantityMin,
      s.quantityMax,
      s.quantityStep,
      s.surchargePercent,
      s.minPrice,
      s.recurringInterval ? INTERVAL_ADJECTIVE[s.recurringInterval as Interval] ?? "" : "",
      s.priceFrom ? "ja" : "nein",
    ]),
  ]);
}

// ---------------------------------------------------------------- CSV-Import

export interface ImportError {
  line: number;
  message: string;
}

export interface FieldChange {
  field: string;
  from: string | number | boolean | null;
  to: string | number | boolean | null;
}

type CreatePlan = {
  line: number;
  name: string;
  gender: string;
  serviceTypeId: string;
  serviceTypeName: string;
  priceArea5: number | null;
  priceArea3: number | null;
  priceSingle: number;
  sortOrder: number;
  isActive: boolean;
} & Partial<PricingFields>;

export interface ImportPlan {
  updates: { line: number; id: string; name: string; changes: FieldChange[] }[];
  creates: CreatePlan[];
  unchanged: number;
  errors: ImportError[];
  warnings: PlausibilityWarning[];
}

const norm = (s: string) => s.trim().toLocaleLowerCase("de-DE");

function parsePriceType(v: string): PriceType | "package" | null | undefined {
  if (v === "") return undefined;
  const n = norm(v);
  if (n === "paket" || n === "package") return "package";
  for (const t of PRICE_TYPES) if (n === t || n === norm(PRICE_TYPE_CSV[t]) || (t === "quantity" && n.startsWith("menge"))) return t;
  return null;
}

function parseInterval(v: string): Interval | null | undefined {
  if (v.trim() === "") return null;
  const n = norm(v);
  for (const i of INTERVALS) if (n === i || n === norm(INTERVAL_ADJECTIVE[i])) return i;
  return undefined;
}

/**
 * Wertet eine CSV aus, ohne zu speichern. Zeilen mit ID ändern die bestehende Leistung,
 * Zeilen ohne ID legen eine neue an. Gelöscht wird nie. Fehlende Phase-4-Spalten bleiben unverändert.
 */
export async function planImport(tenantId: string, text: string): Promise<ImportPlan> {
  const plan: ImportPlan = { updates: [], creates: [], unchanged: 0, errors: [], warnings: [] };
  const rows = parseCsv(text);
  if (rows.length === 0) {
    plan.errors.push({ line: 1, message: "Die Datei ist leer" });
    return plan;
  }
  if (rows.length - 1 > MAX_IMPORT_ROWS) {
    plan.errors.push({ line: 1, message: `Höchstens ${MAX_IMPORT_ROWS} Zeilen pro Import` });
    return plan;
  }

  const [services, types, vocab] = await Promise.all([
    loadServices(tenantId),
    prisma.tenantServiceType.findMany({ where: { tenantId }, select: { id: true, name: true } }),
    vocabularyFor(tenantId),
  ]);
  const headers = csvHeaders(vocab);
  const header = rows[0].map(norm);
  const col = Object.fromEntries(
    CSV_KEYS.map((k) => {
      const names = [headers[k], ...(CSV_ALIASES[k] ?? [])].map(norm);
      return [k, header.findIndex((h) => names.includes(h))];
    })
  ) as Record<CsvKey, number>;
  const allowedDims = dimensionValues(vocab.dimension);
  const needsDimension = vocab.dimension !== null;
  const required: CsvKey[] = ["category", "name", "single", ...(needsDimension ? (["dimension"] as const) : [])];
  const missing = required.filter((c) => col[c] < 0);
  if (missing.length > 0) {
    plan.errors.push({ line: 1, message: `Spalte fehlt: ${missing.map((m) => headers[m]).join(", ")}` });
    return plan;
  }

  const byId = new Map(services.map((s) => [s.id, s]));
  const typeByName = new Map(types.map((t) => [norm(t.name), t]));
  const seenIds = new Set<string>();
  const merged = new Map(services.map((s) => [s.id, toPriceRow(s)]));

  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const has = (c: CsvKey) => col[c] >= 0;
    const cell = (c: CsvKey) => (has(c) ? (r[col[c]] ?? "").trim() : "");
    const fail = (message: string) => plan.errors.push({ line, message });

    const id = cell("id");
    const gender = needsDimension ? cell("dimension") : "";
    const typeName = cell("category");
    const name = cell("name");
    if (!allowedDims.includes(gender)) {
      return fail(`${headers.dimension} muss ${vocab.dimension!.options.map((o) => `„${o}“`).join(" oder ")} sein, nicht „${gender}“`);
    }
    const type = typeByName.get(norm(typeName));
    if (!type) return fail(`Unbekannte ${headers.category} „${typeName}“ – bitte zuerst anlegen`);
    if (name === "" || name.length > MAX_NAME_LENGTH) return fail("Name fehlt oder ist zu lang");

    const single = parseCsvNumber(cell("single"));
    const area3 = parseCsvNumber(cell("tier3"));
    const area5 = parseCsvNumber(cell("tier5"));
    if (single === null || !isPrice(single)) return fail("Einzelpreis fehlt oder ist ungültig");
    if ((area3 !== null && !isPrice(area3)) || (area5 !== null && !isPrice(area5))) return fail("Staffelpreis ist ungültig");
    const sortRaw = parseCsvNumber(cell("sortOrder"));
    if (sortRaw !== null && (!Number.isInteger(sortRaw) || sortRaw < 0)) return fail("Reihenfolge muss eine ganze Zahl ab 0 sein");
    const active = has("active") ? parseCsvBoolean(cell("active")) : true;
    if (active === null) return fail("Aktiv muss „ja“ oder „nein“ sein");

    // Phase-4-Spalten: nur übernehmen, wenn vorhanden
    const p4: Record<string, unknown> = {};
    const pt = has("priceType") ? parsePriceType(cell("priceType")) : undefined;
    if (pt === null) return fail(`Preisart „${cell("priceType")}“ unbekannt (Staffel, Festpreis, Menge, Zuschlag, Paket)`);
    const existingRow = id ? byId.get(id) : undefined;
    if (pt === "package" && !(existingRow?.isPackage)) return fail("Pakete bitte in der Verwaltung anlegen (enthaltene Leistungen)");
    if (pt !== undefined && pt !== "package" && existingRow?.isPackage) return fail("Diese Leistung ist ein Paket – Preisart bitte auf „Paket“ lassen");
    if (pt !== undefined && pt !== "package") p4.priceType = pt;
    if (has("unit")) p4.unit = cell("unit") || null;
    for (const k of ["quantityMin", "quantityMax", "quantityStep", "surchargePercent", "minPrice"] as const) {
      if (!has(k)) continue;
      const v = parseCsvNumber(cell(k));
      if (v !== null && Number.isNaN(v)) return fail(`${headers[k]} ist keine Zahl`);
      p4[k] = v;
    }
    if (has("interval")) {
      const iv = parseInterval(cell("interval"));
      if (iv === undefined) return fail(`Intervall „${cell("interval")}“ unbekannt (wöchentlich, monatlich, vierteljährlich, jährlich)`);
      p4.recurringInterval = iv;
    }
    if (has("priceFrom")) {
      const b = parseCsvBoolean(cell("priceFrom"));
      if (b === null) return fail("ab-Preis muss „ja“ oder „nein“ sein");
      p4.priceFrom = b;
    }
    const pricing = parsePricingFields(p4, pricingOf(existingRow ?? {}), existingRow?.isPackage ?? false);
    if (!pricing.ok) return fail(pricing.error);

    const values = {
      gender,
      serviceTypeId: type.id,
      name,
      priceArea5: area5 && area5 > 0 ? area5 : null,
      priceArea3: area3 && area3 > 0 ? area3 : null,
      priceSingle: single,
    };

    if (id === "") {
      const sortOrder = sortRaw ?? 0;
      plan.creates.push({ line, ...values, ...pricing.value, serviceTypeName: type.name, sortOrder, isActive: active });
      merged.set(`neu-${line}`, { id: `neu-${line}`, ...values, priceType: pricing.value.priceType });
      return;
    }

    if (!existingRow) return fail(`Leistung mit ID ${id} gibt es bei diesem Mandanten nicht`);
    if (seenIds.has(id)) return fail("Diese ID steht mehrfach in der Datei");
    seenIds.add(id);
    if (existingRow.gender !== gender || existingRow.serviceTypeId !== type.id) {
      return fail(`${headers.dimension} und ${headers.category} einer bestehenden Leistung lassen sich per Import nicht ändern`);
    }

    const target: Record<string, unknown> = { ...values, ...pricing.value, sortOrder: sortRaw ?? existingRow.sortOrder, isActive: active };
    const changes: FieldChange[] = [];
    for (const field of [
      "name", "priceArea5", "priceArea3", "priceSingle", "sortOrder", "isActive",
      "priceType", "unit", "quantityMin", "quantityMax", "quantityStep", "surchargePercent", "minPrice", "recurringInterval", "priceFrom",
    ] as const) {
      if (target[field] === undefined) continue;
      if (existingRow[field] !== target[field]) changes.push({ field, from: existingRow[field], to: target[field] as FieldChange["to"] });
    }
    if (changes.length === 0) {
      plan.unchanged++;
      return;
    }
    plan.updates.push({ line, id, name: existingRow.name, changes });
    merged.set(id, { ...merged.get(id)!, ...values, ...(pricing.value.priceType ? { priceType: pricing.value.priceType } : {}) });
  });

  plan.warnings = plausibilityWarnings([...merged.values()], warningLabels(vocab));
  return plan;
}

/** Führt einen fehlerfreien Importplan in einer Transaktion aus. */
export async function applyImport(tenantId: string, plan: ImportPlan) {
  const existing = new Map(
    (await prisma.tenantService.findMany({ where: { tenantId, id: { in: plan.updates.map((u) => u.id) } } })).map((e) => [e.id, e])
  );
  await prisma.$transaction([
    ...plan.updates.map((u) => {
      const data: Record<string, unknown> = Object.fromEntries(u.changes.map((c) => [c.field, c.to]));
      const old = existing.get(u.id);
      if (old?.isExample && touchesPrice(data, old)) data.isExample = false;
      return prisma.tenantService.update({ where: { id: u.id, tenantId }, data });
    }),
    ...plan.creates.map(({ line: _line, serviceTypeName: _t, ...data }) => prisma.tenantService.create({ data: { ...data, tenantId } })),
  ]);
}
