/**
 * Phase 4 – Nachweis: Bestehende Beauty-Mandanten liefern nach der Migration identische Summen.
 *
 * Ablauf auf einer eigenen Wegwerf-Datenbank:
 *   1. Schema bis VOR der Migration 20261225100000_neutral_model aufbauen
 *   2. Beauty-Daten anlegen (alle bekannten Sonderfälle: fehlende/0/zu hohe Staffelpreise, Pakete,
 *      krumme Beträge, inaktive Leistungen, gespeicherte Angebote)
 *   3. Alle Auswahlen mit dem eingefrorenen alten Kern rechnen (alte Spalten, per SQL gelesen)
 *   4. Migration ausführen
 *   5. Dieselben Auswahlen über die neuen Wege rechnen – Server-Umwandlung, quoteSelection (DB),
 *      Browser-Weg (transformPricingData → pricing.toQuoteService) – und jede Summe und Zeile vergleichen
 *
 * Mit TOTALS_PROOF_URL läuft derselbe Ablauf ohne Schritt 2 auf einer lokalen KOPIE der Produktion
 * (Datenbankname muss "copy" oder "test" enthalten, nur localhost):
 *   TOTALS_PROOF_URL=postgresql://postgres:test@localhost:55432/prod_copy npx vitest run tests/identical-totals.test.ts
 */
import { execSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as legacy from "@/lib/legacy/quoteV1";
import { proveIdenticalTotals, rng, selectionsFor, type LegacyRow } from "@/lib/totalsProof";
import { DEFAULT_RULES, rulesFor, type QuoteService } from "@/lib/quote";

const proof = vi.hoisted(() => ({ client: null as unknown as PrismaClient }));
vi.mock("@/lib/prisma", () => ({
  default: new Proxy(
    {},
    {
      get(_t, key) {
        const v = (proof.client as unknown as Record<string | symbol, unknown>)[key];
        return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(proof.client) : v;
      },
    }
  ),
}));

const NEW_MIGRATION = "20261225100000_neutral_model";
const ROOT = path.resolve(__dirname, "..");
const external = process.env.TOTALS_PROOF_URL;

function proofUrl(): string {
  if (external) {
    const u = new URL(external);
    if (!["localhost", "127.0.0.1", "postgres"].includes(u.hostname) || !/copy|test/i.test(u.pathname)) {
      throw new Error("TOTALS_PROOF_URL muss eine lokale Kopie sein (Name mit copy oder test)");
    }
    return external;
  }
  const u = new URL(process.env.TEST_DATABASE_URL!);
  u.pathname = "/totals_proof_test";
  return u.toString();
}

let workDir = "";
let url = "";
let admin: PrismaClient;
let legacyRows: LegacyRow[] = [];
let offerSelections = new Map<string, string[][]>();

function deploy() {
  execSync(`npx prisma migrate deploy --schema "${path.join(workDir, "schema.prisma")}"`, {
    cwd: ROOT,
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: url },
  });
}

function copyMigrations(include: (name: string) => boolean) {
  const src = path.join(ROOT, "prisma", "migrations");
  for (const entry of readdirSync(src)) {
    if (entry === "migration_lock.toml" || include(entry)) {
      cpSync(path.join(src, entry), path.join(workDir, "migrations", entry), { recursive: true });
    }
  }
}

// ------------------------------------------------------------------ Testdaten (alter Stand)

async function seedLegacy(db: PrismaClient) {
  const next = rng(20261225);
  const pick = <T,>(xs: T[]) => xs[Math.floor(next() * xs.length)];
  const now = new Date("2026-12-01T10:00:00Z");
  const tenants = [
    { id: "t-skin", slug: "skin", genders: { Frau: 9, Mann: 5 }, perCat: 11 },
    { id: "t-small", slug: "small", genders: { Frau: 1 }, perCat: 5 },
  ];
  // Euro-Beträge mit allen Sonderfällen der Umrechnung
  const odd = [19.99, 1.005, 0.5, 1234.56, 99.995, 0.01, 59.9, 333.33, 7.15, 1000000];
  let n = 0;
  for (const t of tenants) {
    await db.$executeRawUnsafe(
      `INSERT INTO "Tenant" (id, slug, name, "updatedAt") VALUES ($1, $2, $3, $4)`,
      t.id, t.slug, t.slug.toUpperCase(), now
    );
    for (const [gender, cats] of Object.entries(t.genders)) {
      for (let c = 0; c < cats; c++) {
        const typeId = `${t.id}-${gender}-type${c}`;
        await db.$executeRawUnsafe(
          `INSERT INTO "TenantServiceType" (id, "tenantId", name, "sortOrder", "isActive", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6)`,
          typeId, t.id, `Kategorie ${gender} ${c}`, c, c !== 3, now
        );
        const singles: string[] = [];
        for (let s = 0; s < t.perCat; s++) {
          const id = `${typeId}-s${s}`;
          const kind = n++ % 9;
          const single = kind === 8 ? pick(odd) : Math.round(next() * 40000) / 100 + (kind === 7 ? 0 : 10);
          const tier3 = [0, 1, 4].includes(kind) ? Math.round(single * (0.6 + next() * 0.3) * 100) / 100 : kind === 5 ? 0 : kind === 6 ? single * 1.2 : null;
          const tier5 = [0, 2, 4].includes(kind) ? Math.round(single * (0.4 + next() * 0.3) * 100) / 100 : kind === 3 ? pick(odd) : null;
          const isActive = next() > 0.08;
          await db.$executeRawUnsafe(
            `INSERT INTO "TenantService" (id, "tenantId", gender, name, "priceArea5", "priceArea3", "priceSingle", "sortOrder", "isActive", "updatedAt", "serviceTypeId", "isPackage", sessions)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,false,1)`,
            id, t.id, gender, `Leistung ${c}.${s}${kind === 7 ? " · Ner Paket" : ""}`, tier5, tier3, kind === 7 ? 0 : single, s, isActive, now, typeId
          );
          singles.push(id);
        }
        // zwei Pakete je Kategorie
        for (let p = 0; p < 2; p++) {
          const id = `${typeId}-pkg${p}`;
          await db.$executeRawUnsafe(
            `INSERT INTO "TenantService" (id, "tenantId", gender, name, "priceArea5", "priceArea3", "priceSingle", "sortOrder", "isActive", "updatedAt", "serviceTypeId", "isPackage", sessions)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9,$10,true,$11)`,
            id, t.id, gender, `Paket ${c}.${p}`, p === 0 ? 50 : null, p === 0 ? 80 : null, Math.round(next() * 90000) / 100, 100 + p, now, typeId, 1 + p * 2
          );
          for (const item of singles.slice(p, p + 3)) {
            await db.$executeRawUnsafe(`INSERT INTO "PackageItem" ("packageId", "serviceId") VALUES ($1,$2)`, id, item);
          }
        }
      }
    }
    // gespeicherte Angebote (Auswahl = Zeilen)
    const ids = (await db.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "TenantService" WHERE "tenantId" = $1 AND gender = 'Frau' ORDER BY id`, t.id)).map((r) => r.id);
    for (let o = 0; o < 20; o++) {
      const sel = Array.from(new Set(Array.from({ length: 1 + Math.floor(next() * 9) }, () => pick(ids))));
      await db.$executeRawUnsafe(
        `INSERT INTO "Offer" (id, "tenantId", rules, lines, "singleTotalCents", "subtotalCents", "discountBp", "discountCents", "totalCents") VALUES ($1,$2,$3::jsonb,$4::jsonb,0,0,0,0,0)`,
        `${t.id}-offer${o}`, t.id, JSON.stringify(legacy.DEFAULT_RULES), JSON.stringify(sel.map((serviceId) => ({ serviceId })))
      );
    }
  }
}

async function readLegacy(db: PrismaClient) {
  legacyRows = (
    await db.$queryRawUnsafe<(Omit<LegacyRow, "category"> & { typeName: string })[]>(
      `SELECT s.id, s."tenantId", s.gender, s.name, s."isPackage", s."priceSingle", s."priceArea3", s."priceArea5", t.name AS "typeName"
       FROM "TenantService" s JOIN "TenantServiceType" t ON t.id = s."serviceTypeId" ORDER BY s."tenantId", s.gender, t."sortOrder", s."sortOrder", s.id`
    )
  ).map(({ typeName, ...r }) => ({ ...r, category: typeName }));
  const offers = await db.$queryRawUnsafe<{ tenantId: string; lines: { serviceId: string }[] }[]>(`SELECT "tenantId", lines FROM "Offer"`);
  offerSelections = new Map();
  for (const o of offers) {
    const sel = (Array.isArray(o.lines) ? o.lines : []).map((l) => l.serviceId).filter((x): x is string => typeof x === "string");
    offerSelections.set(o.tenantId, [...(offerSelections.get(o.tenantId) ?? []), sel]);
  }
}

beforeAll(async () => {
  url = proofUrl();
  workDir = mkdtempSync(path.join(tmpdir(), "gc-proof-"));
  cpSync(path.join(ROOT, "prisma", "schema.prisma"), path.join(workDir, "schema.prisma"));
  if (!external) {
    admin = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS totals_proof_test WITH (FORCE)`);
    await admin.$executeRawUnsafe(`CREATE DATABASE totals_proof_test`);
  }
  // 1. alter Stand
  copyMigrations((name) => name < NEW_MIGRATION);
  deploy();
  proof.client = new PrismaClient({ datasourceUrl: url });
  if (!external) await seedLegacy(proof.client);
  // 3. alte Summen-Grundlage lesen (nur alte Spalten)
  await readLegacy(proof.client);
  // 4. Migration(en): Phase 4 und alle späteren (z. B. Phase 5) – Summen müssen gleich bleiben
  copyMigrations((name) => name >= NEW_MIGRATION);
  deploy();
}, 180_000);

afterAll(async () => {
  await proof.client?.$disconnect();
  if (!external && admin) {
    await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS totals_proof_test WITH (FORCE)`);
    await admin.$disconnect();
  }
  if (workDir) rmSync(workDir, { recursive: true, force: true });
});

describe("Phase 4 – identische Summen nach der Migration", () => {
  it("Testdaten decken die Sonderfälle ab", () => {
    expect(legacyRows.length).toBeGreaterThan(external ? 0 : 150);
    if (external) return;
    expect(legacyRows.some((r) => r.isPackage)).toBe(true);
    expect(legacyRows.some((r) => r.priceArea3 === 0)).toBe(true);
    expect(legacyRows.some((r) => r.priceArea3 !== null && r.priceArea3 > r.priceSingle)).toBe(true);
    expect(legacyRows.some((r) => r.priceSingle === 1.005)).toBe(true);
    expect(legacyRows.some((r) => r.priceSingle === 0)).toBe(true);
  });

  it("Bestehende Mandanten bekommen die Beauty-Begriffe, Frau/Mann und die Staffel 3/5", async () => {
    const tenants = await proof.client.tenant.findMany();
    for (const t of tenants) {
      expect(t.dimensionLabel).toBe("Geschlecht");
      expect(t.dimensionOptions).toEqual(["Frau", "Mann"]);
      expect(t.terms).toBeNull();
      expect([t.tier3At, t.tier5At, t.industry]).toEqual([3, 5, "beauty"]);
      expect(rulesFor(t)).toEqual(DEFAULT_RULES);
    }
    const changed = await proof.client.tenantService.count({
      where: { OR: [{ priceType: { not: "tiered" } }, { isExample: true }, { priceFrom: true }, { NOT: { minPrice: null } }, { NOT: { recurringInterval: null } }] },
    });
    expect(changed).toBe(0);
  });

  it("Server-Umwandlung: jede Auswahl liefert dieselben Summen und Zeilen wie der alte Kern", async () => {
    const { quoteServiceFromRow } = await import("@/lib/offers");
    const rows = await proof.client.tenantService.findMany({ include: { serviceType: { select: { name: true } } } });
    const tenants = await proof.client.tenant.findMany();
    const current = new Map<string, QuoteService>(rows.map((r) => [r.id, quoteServiceFromRow(r)]));
    const report = proveIdenticalTotals(legacyRows, current, (id) => rulesFor(tenants.find((t) => t.id === id)), {
      extra: offerSelections,
    });
    console.info(
      `Summen-Nachweis: ${report.tenants} Mandanten, ${report.groups} Gruppen, ${report.selections} Auswahlen, ${report.calculations} Rechnungen, ${report.mismatches.length} Abweichungen`
    );
    expect(report.mismatches).toEqual([]);
    expect(report.calculations).toBeGreaterThan(external ? 0 : 50_000);
  }, 120_000);

  it("Browser-Weg (transformPricingData → Rechner) liefert dieselben Summen", async () => {
    const { pricingInclude, transformToGenderPricingData } = await import("@/lib/transformPricingData");
    const { quoteFor } = await import("@/lib/pricing");
    const rows = await proof.client.tenantService.findMany({ include: pricingInclude, orderBy: { sortOrder: "asc" } });
    const legacyById = new Map(legacyRows.map((r) => [r.id, legacy.quoteServiceFromEuro(r)]));
    let checked = 0;
    for (const tenantId of new Set(rows.map((r) => r.tenantId))) {
      const data = transformToGenderPricingData(rows.filter((r) => r.tenantId === tenantId));
      for (const [, byCategory] of Object.entries(data)) {
        const items = Object.entries(byCategory).flatMap(([category, list]) => list.map((treatment) => ({ treatment, category })));
        const byId = new Map(items.map((i) => [i.treatment.id, i]));
        for (const [i, sel] of selectionsFor([...byId.keys()], { random: 400, maxTriples: 4000 }).entries()) {
          const discount = [0, 12.5, 33.33][i % 3];
          const old = legacy.calculateQuote(sel.map((id) => legacyById.get(id)!), discount);
          const cur = quoteFor(sel.map((id) => byId.get(id)!), discount);
          expect([cur.subtotalCents, cur.totalCents, cur.singleTotalCents, cur.lines.map((l) => l.unitCents)]).toEqual([
            old.subtotalCents,
            old.totalCents,
            old.singleTotalCents,
            old.lines.map((l) => l.unitCents),
          ]);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(external ? 0 : 5000);
  }, 120_000);

  it("Datenbank-Weg (quoteSelection wie beim Speichern und Versenden) liefert dieselben Summen", async () => {
    const { quoteSelection } = await import("@/lib/offers");
    const active = await proof.client.tenantService.findMany({ where: { isActive: true }, select: { id: true, tenantId: true, gender: true } });
    const legacyById = new Map(legacyRows.map((r) => [r.id, legacy.quoteServiceFromEuro(r)]));
    let checked = 0;
    const groups = new Map<string, string[]>();
    for (const r of active) groups.set(`${r.tenantId}|${r.gender}`, [...(groups.get(`${r.tenantId}|${r.gender}`) ?? []), r.id]);
    for (const [key, ids] of groups) {
      const tenantId = key.split("|")[0];
      const sels = selectionsFor(ids, { random: 60, maxTriples: 60 }).filter((_, i) => i % 7 === 0).slice(0, 120);
      for (const [i, sel] of sels.entries()) {
        const discount = [0, 10, 33.33][i % 3];
        const q = await quoteSelection(tenantId, sel, discount);
        expect(q.ok).toBe(true);
        if (!q.ok) continue;
        const old = legacy.calculateQuote(sel.map((id) => legacyById.get(id)!), discount);
        expect({ ...q.value, recurring: undefined, priceFrom: undefined }).toEqual({ ...old, recurring: undefined, priceFrom: undefined });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(external ? 0 : 200);
  }, 120_000);
});
