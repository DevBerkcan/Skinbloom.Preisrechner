/** Phase 1.8: Kundendaten und Datenschutz. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ adminId: null as string | null }));
vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-auth")>()),
  getServerSession: vi.fn(async () => (session.adminId ? { adminId: session.adminId, user: {} } : null)),
}));

import prisma from "@/lib/prisma";
import * as customers from "@/app/api/customers/route";
import * as customer from "@/app/api/customers/[id]/route";
import * as exportRoute from "@/app/api/customers/[id]/export/route";
import * as auditRoute from "@/app/api/customers/[id]/audit/route";
import * as tenants from "@/app/api/tenants/route";
import * as legal from "@/app/api/legal/route";
import * as cron from "@/app/api/cron/retention/route";
import ImpressumPage from "@/app/impressum/page";
import DatenschutzPage from "@/app/datenschutz/page";
import TenantPrivacyPage from "@/app/[slug]/datenschutz/page";
import { HEALTH_CONSENT_VERSION, retentionCutoff } from "@/lib/privacy";
import { SESSION_ONLY_SUFFIXES, clearPersonalBrowserData } from "@/hooks/useLocalStorage";
import { Fixture, idParams, navigationOutcome, req, seed, slugParams } from "./helpers";

let f: Fixture;

const create = (json: Record<string, unknown>, slug = "alpha") =>
  customers.POST(req("/", { method: "POST", json: { firstName: "Erika", lastName: "Muster", tenantSlug: slug, ...json } }));
const put = (id: string, json: Record<string, unknown>) => customer.PUT(req("/", { method: "PUT", json }), idParams(id));
const setHealthField = (enabled: boolean, tenantId = f.a.tenant.id) =>
  prisma.tenant.update({ where: { id: tenantId }, data: { healthFieldEnabled: enabled } });
const ageCustomer = (id: string, months: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return prisma.$executeRaw`UPDATE "Customer" SET "updatedAt" = ${d} WHERE id = ${id}`;
};

beforeAll(async () => {
  f = await seed();
});
beforeEach(() => {
  session.adminId = f.a.admin.id;
});

describe("Gesundheitsangaben", () => {
  it("abgelehnt, solange das Feld für den Mandanten aus ist (Standard)", async () => {
    const res = await create({ healthInfo: "Allergie gegen X", healthConsent: true });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("nicht aktiviert");
  });

  it("abgelehnt ohne ausdrückliche Einwilligung", async () => {
    await setHealthField(true);
    const res = await create({ healthInfo: "Allergie gegen X" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("Einwilligung");
  });

  it("mit Einwilligung: gespeichert inkl. Zeitpunkt, Textversion und Admin", async () => {
    await setHealthField(true);
    const res = await create({ healthInfo: "  Allergie gegen X  ", healthConsent: true });
    expect(res.status).toBe(201);
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: (await res.json()).id } });
    expect(c).toMatchObject({
      healthInfo: "Allergie gegen X",
      healthConsentVersion: HEALTH_CONSENT_VERSION,
      healthConsentAdminId: f.a.admin.id,
    });
    expect(Date.now() - c.healthConsentAt!.getTime()).toBeLessThan(60_000);
  });

  it("Liste ohne Gesundheitsangaben, Detail mit", async () => {
    await setHealthField(true);
    const id = (await (await create({ healthInfo: "Hauttyp II", healthConsent: true })).json()).id;
    const list = await (await customers.GET(req("/?slug=alpha"))).json();
    const row = list.find((c: { id: string }) => c.id === id);
    expect(row).not.toHaveProperty("healthInfo");
    expect(row.healthConsentAt).toBeTruthy();
    const detail = await (await customer.GET(req("/"), idParams(id))).json();
    expect(detail.healthInfo).toBe("Hauttyp II");
  });

  it("Ändern behält Einwilligung; Widerruf löscht Angaben und Einwilligung", async () => {
    await setHealthField(true);
    const id = (await (await create({ healthInfo: "A", healthConsent: true })).json()).id;
    expect((await put(id, { healthInfo: "B" })).status).toBe(200);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).healthInfo).toBe("B");

    expect((await put(id, { healthConsent: false })).status).toBe(200);
    expect(await prisma.customer.findUniqueOrThrow({ where: { id } })).toMatchObject({
      healthInfo: null,
      healthConsentAt: null,
      healthConsentVersion: null,
    });
    expect(await prisma.auditLog.count({ where: { customerId: id, action: "customer.health-consent-withdrawn" } })).toBe(1);
  });

  it("nachträglich nur mit Einwilligung", async () => {
    await setHealthField(true);
    const id = (await (await create({})).json()).id;
    expect((await put(id, { healthInfo: "neu" })).status).toBe(400);
    expect((await put(id, { healthInfo: "neu", healthConsent: true })).status).toBe(200);
  });

  it("Notizfeld fragt nicht mehr nach Gesundheitsdaten", () => {
    const src = readFileSync(join(__dirname, "../src/components/CustomerDialog.tsx"), "utf8");
    expect(src).not.toMatch(/Notizen \(Hauttyp|keine Allergien bekannt/);
  });
});

describe("Kunden-API", () => {
  it("PUT ändert nur mitgeschickte Felder (E-Mail bleibt erhalten)", async () => {
    const id = (await (await create({ email: "e@example.com", phone: "123" })).json()).id;
    await put(id, { notes: "Rückruf" });
    expect(await prisma.customer.findUniqueOrThrow({ where: { id } })).toMatchObject({
      email: "e@example.com",
      phone: "123",
      notes: "Rückruf",
    });
  });
});

describe("Zugriffsprotokoll", () => {
  it("protokolliert Anlegen, Liste, Ansehen, Ändern, Export, Löschen – ohne Kundendaten", async () => {
    const id = (await (await create({ email: "geheim@example.com" })).json()).id;
    await customers.GET(req("/?slug=alpha"));
    await customer.GET(req("/"), idParams(id));
    await put(id, { notes: "x" });
    await exportRoute.GET(req("/"), idParams(id));
    await customer.DELETE(req("/", { method: "DELETE" }), idParams(id));

    const entries = await prisma.auditLog.findMany({ where: { customerId: id }, orderBy: { createdAt: "asc" } });
    expect(entries.map((e) => e.action)).toEqual([
      "customer.create",
      "customer.view",
      "customer.update",
      "customer.export",
      "customer.delete",
    ]);
    expect(entries.every((e) => e.adminId === f.a.admin.id && e.tenantId === f.a.tenant.id)).toBe(true);
    expect(JSON.stringify(entries)).not.toMatch(/Erika|Muster|geheim@/);
    expect(await prisma.auditLog.count({ where: { action: "customer.list", adminId: f.a.admin.id } })).toBeGreaterThan(0);
  });

  it("Protokoll und Export nur für den eigenen Mandanten", async () => {
    const id = (await (await create({})).json()).id;
    session.adminId = f.b.admin.id;
    expect((await auditRoute.GET(req("/"), idParams(id))).status).toBe(404);
    expect((await exportRoute.GET(req("/"), idParams(id))).status).toBe(404);
    session.adminId = null;
    expect((await exportRoute.GET(req("/"), idParams(id))).status).toBe(401);
  });

  it("Protokoll zeigt Zugang statt ID", async () => {
    const id = (await (await create({})).json()).id;
    const log = await (await auditRoute.GET(req("/"), idParams(id))).json();
    expect(log[0]).toMatchObject({ action: "customer.create", admin: "admin-alpha" });
  });
});

describe("Export (Auskunft)", () => {
  it("liefert alle Daten des Kunden als Download inkl. Protokoll", async () => {
    await setHealthField(true);
    const id = (await (await create({ email: "e@example.com", healthInfo: "Hauttyp II", healthConsent: true })).json()).id;
    const res = await exportRoute.GET(req("/"), idParams(id));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const data = await res.json();
    expect(data.customer).toMatchObject({ firstName: "Erika", email: "e@example.com", healthInfo: "Hauttyp II" });
    expect(data.customer).not.toHaveProperty("tenantId");
    expect(data.customer).not.toHaveProperty("healthConsentAdminId");
    expect(data.controller.name).toBe("ALPHA");
    expect(data.accessLog.map((e: { action: string }) => e.action)).toContain("customer.create");
  });
});

describe("Löschfrist", () => {
  const setRetention = (months: number | null, tenantId = f.a.tenant.id) =>
    prisma.tenant.update({ where: { id: tenantId }, data: { retentionMonths: months } });

  it("Stichtag", () => {
    expect(retentionCutoff(12, new Date("2026-12-24T00:00:00Z")).toISOString()).toBe("2025-12-24T00:00:00.000Z");
  });

  it("ohne Frist wird nichts gelöscht", async () => {
    await setRetention(null);
    const id = (await (await create({})).json()).id;
    await ageCustomer(id, 60);
    await customers.GET(req("/?slug=alpha"));
    expect(await prisma.customer.count({ where: { id } })).toBe(1);
  });

  it("abgelaufene Kunden werden beim Abruf gelöscht und protokolliert, aktuelle bleiben", async () => {
    await setRetention(12);
    const old = (await (await create({})).json()).id;
    const fresh = (await (await create({})).json()).id;
    await ageCustomer(old, 13);
    await ageCustomer(fresh, 11);
    // Kunde eines anderen Mandanten ohne Frist bleibt unberührt
    await ageCustomer(f.b.customer.id, 60);

    const list = await (await customers.GET(req("/?slug=alpha"))).json();
    expect(list.map((c: { id: string }) => c.id)).not.toContain(old);
    expect(await prisma.customer.count({ where: { id: old } })).toBe(0);
    expect(await prisma.customer.count({ where: { id: fresh } })).toBe(1);
    expect(await prisma.customer.count({ where: { id: f.b.customer.id } })).toBe(1);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { customerId: old, action: "customer.purge" } });
    expect(log.adminId).toBeNull();
    await setRetention(null);
  });

  describe("Zeitplan-Route", () => {
    afterEach(() => {
      delete process.env.CRON_SECRET;
    });
    const call = (auth?: string) =>
      cron.GET(new Request("http://localhost/api/cron/retention", { headers: auth ? { authorization: auth } : {} }));

    it("ohne CRON_SECRET immer gesperrt", async () => {
      expect((await call("Bearer ")).status).toBe(401);
      expect((await call()).status).toBe(401);
    });

    it("falsches Geheimnis: 401; richtiges: löscht abgelaufene Kunden aller Mandanten", async () => {
      process.env.CRON_SECRET = "s3cret-value";
      expect((await call("Bearer falsch")).status).toBe(401);
      await setRetention(6, f.b.tenant.id);
      const c = await prisma.customer.create({ data: { tenantId: f.b.tenant.id, firstName: "A", lastName: "B" } });
      await ageCustomer(c.id, 7);
      const res = await call("Bearer s3cret-value");
      expect(res.status).toBe(200);
      expect((await res.json()).deleted[f.b.tenant.id]).toBeGreaterThanOrEqual(1);
      expect(await prisma.customer.count({ where: { id: c.id } })).toBe(0);
      await setRetention(null, f.b.tenant.id);
    });
  });
});

describe("Mandanten-Einstellungen", () => {
  const update = (json: Record<string, unknown>) =>
    tenants.PUT(req("/", { method: "PUT", json: { id: f.a.tenant.id, ...json } }));
  beforeEach(() => {
    session.adminId = f.superAdmin.id;
  });

  it.each<[string, Record<string, unknown>]>([
    ["Löschfrist 0", { retentionMonths: 0 }],
    ["Löschfrist 121", { retentionMonths: 121 }],
    ["Löschfrist Text", { retentionMonths: "12" }],
    ["Gesundheitsfeld kein Boolean", { healthFieldEnabled: "ja" }],
  ])("lehnt ab: %s", async (_n, json) => {
    expect((await update(json)).status).toBe(400);
  });

  it("speichert Frist, Hinweis und Schalter; leer = aus", async () => {
    expect((await update({ retentionMonths: 24, privacyNotice: "  Hinweis  ", healthFieldEnabled: true })).status).toBe(200);
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id: f.a.tenant.id } })).toMatchObject({
      retentionMonths: 24,
      privacyNotice: "Hinweis",
      healthFieldEnabled: true,
    });
    await update({ retentionMonths: null, privacyNotice: "" });
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id: f.a.tenant.id } })).toMatchObject({
      retentionMonths: null,
      privacyNotice: null,
    });
  });

  it("Mandanten-Admin darf Datenschutz-Einstellungen nicht ändern", async () => {
    session.adminId = f.a.admin.id;
    expect((await update({ retentionMonths: 1 })).status).toBe(403);
  });

  it("impressum/datenschutz sind als Slug reserviert", async () => {
    for (const slug of ["impressum", "datenschutz"]) {
      const res = await tenants.POST(req("/", { method: "POST", json: { slug, name: "X" } }));
      expect(res.status).toBe(400);
    }
  });
});

describe("Öffentliche Rechtstexte (ohne Login)", () => {
  const html = async (el: Promise<React.ReactElement>) => renderToStaticMarkup(await el).replace(/\u00a0/g, " ");

  beforeEach(() => {
    session.adminId = null;
  });

  it("Impressum und Datenschutz erreichbar, auch ohne Inhalt", async () => {
    expect(await html(ImpressumPage())).toContain("Impressum");
    expect(await html(DatenschutzPage())).toContain("in Kürze ergänzt");
  });

  it("Superadmin pflegt Texte; Mandanten-Admin nicht", async () => {
    session.adminId = f.a.admin.id;
    expect((await legal.PUT(req("/", { method: "PUT", json: { key: "impressum", content: "x" } }))).status).toBe(403);
    session.adminId = f.superAdmin.id;
    expect((await legal.PUT(req("/", { method: "PUT", json: { key: "agb", content: "x" } }))).status).toBe(400);
    const res = await legal.PUT(req("/", { method: "PUT", json: { key: "impressum", content: "Gentle Calc\nMusterstraße 1" } }));
    expect(res.status).toBe(200);
    session.adminId = null;
    expect(await html(ImpressumPage())).toContain("Musterstraße 1");
  });

  it("Datenschutzhinweis des Mandanten öffentlich; ohne Hinweis oder inaktiv: 404", async () => {
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { privacyNotice: "Wir verarbeiten …" } });
    const page = await html(TenantPrivacyPage(slugParams("alpha")));
    expect(page).toContain("Wir verarbeiten");
    expect(page).toContain("ALPHA");
    expect(await navigationOutcome(() => TenantPrivacyPage(slugParams("beta")))).toBe("404");
    await prisma.tenant.update({ where: { id: f.c.tenant.id }, data: { privacyNotice: "inaktiv" } });
    expect(await navigationOutcome(() => TenantPrivacyPage(slugParams("gamma")))).toBe("404");
  });
});

describe("Browser-Speicher", () => {
  function fakeStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return {
      get length() {
        return data.size;
      },
      key: (i: number) => [...data.keys()][i] ?? null,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
      keys: () => [...data.keys()],
    };
  }

  it("Notizen und Vergleiche nur in sessionStorage", () => {
    const src = readFileSync(join(__dirname, "../src/components/homepage.tsx"), "utf8");
    expect(src).toMatch(/useSessionStorage<string\[\]>\(`\$\{slug\}-sessionNotes`/);
    expect(src).toMatch(/useSessionStorage<COMPARISON_ITEM\[\]>\(`\$\{slug\}-comparisons`/);
    expect(src).not.toMatch(/useLocalStorage<[^>]+>\(`\$\{slug\}-(sessionNotes|comparisons)`/);
  });

  it("Abmelden löscht Sitzungsdaten und alte localStorage-Reste, behält Theme", () => {
    const local = fakeStorage({ "alpha-sessionNotes": "[]", "beta-comparisons": "[]", "zoey-theme": "dark", "alpha-gender": '"Frau"' });
    const sess = fakeStorage({ "alpha-sessionNotes": '["x"]' });
    vi.stubGlobal("window", { localStorage: local, sessionStorage: sess });
    try {
      clearPersonalBrowserData();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(sess.keys()).toEqual([]);
    expect(local.keys().sort()).toEqual(["alpha-gender", "zoey-theme"]);
    expect(SESSION_ONLY_SUFFIXES).toContain("-sessionNotes");
  });
});
