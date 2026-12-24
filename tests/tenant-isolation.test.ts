/**
 * Mandantentrennung (Phase 1.1): Ein Admin von Mandant A darf Daten von
 * Mandant B weder lesen noch ändern noch löschen; /admin/* und die
 * Superadmin-APIs nur für Superadmins; deaktivierte Mandanten haben keinen Zugriff.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ adminId: null as string | null }));
const sendMail = vi.hoisted(() => vi.fn(async () => ({ data: { id: "mail-1" }, error: null })));

vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-auth")>()),
  getServerSession: vi.fn(async () => (session.adminId ? { adminId: session.adminId, user: {} } : null)),
}));
vi.mock("resend", () => ({ Resend: class { emails = { send: sendMail }; } }));
// Der Rechner selbst ist eine Client-Komponente und hier nicht Gegenstand des Tests.
vi.mock("@/components/homepage", () => ({ default: () => null }));

import prisma from "@/lib/prisma";
import { getAuth } from "@/lib/authz";
import { authOptions, DEACTIVATED_MESSAGE } from "@/lib/auth";
import * as customers from "@/app/api/customers/route";
import * as customer from "@/app/api/customers/[id]/route";
import * as tenantBySlug from "@/app/api/tenants/[slug]/route";
import * as services from "@/app/api/tenants/[slug]/services/route";
import * as serviceTypes from "@/app/api/tenants/[slug]/service-types/route";
import * as tenants from "@/app/api/tenants/route";
import * as admins from "@/app/api/admins/route";
import * as changePassword from "@/app/api/changePassword/route";
import * as sendEmail from "@/app/api/offers/send-email/route";
import SuperAdminLayout from "@/app/admin/layout";
import TenantAdminLayout from "@/app/[slug]/admin/layout";
import TenantPage from "@/app/[slug]/page";
import { Fixture, PASSWORD, idParams, navigationOutcome, req, seed, slugParams } from "./helpers";

let f: Fixture;
const as = (adminId: string | null) => (session.adminId = adminId);

function offerForm(tenantSlug?: string, offerId = "kein-angebot") {
  const form = new FormData();
  form.set("offerId", offerId);
  form.set("pdf", new Blob(["%PDF-1.4"], { type: "application/pdf" }), "a.pdf");
  if (tenantSlug) form.set("tenantSlug", tenantSlug);
  return form;
}

type Authorize = (c: Record<string, string>, r: unknown) => Promise<unknown>;
const authorize = (authOptions.providers[0] as unknown as { options: { authorize: Authorize } }).options.authorize;

beforeAll(async () => {
  f = await seed();
});
beforeEach(() => {
  as(null);
  sendMail.mockClear();
});

/** Jede Route, einmal aufgerufen – für die "nicht angemeldet"-Prüfung. */
const allRoutes = (): [string, () => Promise<Response>][] => [
  ["GET customers", () => customers.GET(req("/api/customers"))],
  ["POST customers", () => customers.POST(req("/api/customers", { method: "POST", json: { firstName: "x", lastName: "y", tenantSlug: "alpha" } }))],
  ["GET customer", () => customer.GET(req("/"), idParams(f.a.customer.id))],
  ["PUT customer", () => customer.PUT(req("/", { method: "PUT", json: { firstName: "x", lastName: "y" } }), idParams(f.a.customer.id))],
  ["DELETE customer", () => customer.DELETE(req("/", { method: "DELETE" }), idParams(f.a.customer.id))],
  ["GET tenant", () => tenantBySlug.GET(req("/"), slugParams("alpha"))],
  ["GET services", () => services.GET(req("/"), slugParams("alpha"))],
  ["POST services", () => services.POST(req("/", { method: "POST", json: {} }), slugParams("alpha"))],
  ["PUT services", () => services.PUT(req("/", { method: "PUT", json: {} }), slugParams("alpha"))],
  ["DELETE services", () => services.DELETE(req(`/?id=${f.a.service.id}`, { method: "DELETE" }), slugParams("alpha"))],
  ["GET service-types", () => serviceTypes.GET(req("/"), slugParams("alpha"))],
  ["POST service-types", () => serviceTypes.POST(req("/", { method: "POST", json: {} }), slugParams("alpha"))],
  ["PUT service-types", () => serviceTypes.PUT(req("/", { method: "PUT", json: {} }), slugParams("alpha"))],
  ["DELETE service-types", () => serviceTypes.DELETE(req(`/?id=${f.a.type.id}`, { method: "DELETE" }), slugParams("alpha"))],
  ["GET tenants", () => tenants.GET()],
  ["POST tenants", () => tenants.POST(req("/", { method: "POST", json: { name: "X", slug: "x" } }))],
  ["PUT tenants", () => tenants.PUT(req("/", { method: "PUT", json: { id: f.a.tenant.id, name: "X" } }))],
  ["DELETE tenants", () => tenants.DELETE(req(`/?id=${f.a.tenant.id}`, { method: "DELETE" }))],
  ["GET admins", () => admins.GET(req("/"))],
  ["POST admins", () => admins.POST(req("/", { method: "POST", json: { username: "u", password: "12345678" } }))],
  ["PUT admins", () => admins.PUT(req("/", { method: "PUT", json: { id: f.a.admin.id, password: "neues-passwort" } }))],
  ["DELETE admins", () => admins.DELETE(req(`/?id=${f.a.admin.id}`, { method: "DELETE" }))],
  ["POST changePassword", () => changePassword.POST(req("/", { method: "POST", json: { oldPassword: PASSWORD, newPassword: "neues-passwort" } }))],
  ["POST send-email", () => sendEmail.POST(req("/", { method: "POST", form: offerForm("alpha") }))],
];

describe("nicht angemeldet", () => {
  it("jede API-Route antwortet mit 401 und ändert nichts", async () => {
    const before = await snapshot();
    for (const [name, call] of allRoutes()) {
      expect((await call()).status, name).toBe(401);
    }
    expect(await snapshot()).toEqual(before);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("alle Seiten leiten auf /login", async () => {
    expect(await navigationOutcome(() => SuperAdminLayout({ children: null }))).toBe("/login");
    expect(await navigationOutcome(() => TenantAdminLayout({ children: null, ...slugParams("alpha") }))).toBe("/login");
    expect(await navigationOutcome(() => TenantPage(slugParams("alpha")))).toBe("/login");
  });
});

describe("Admin von Mandant A gegen Mandant B", () => {
  beforeEach(() => as(f.a.admin.id));

  it("Kundenliste: fremder Slug 403, ohne Slug nur eigene Kunden", async () => {
    expect((await customers.GET(req("/api/customers?slug=beta"))).status).toBe(403);
    const own = await (await customers.GET(req("/api/customers"))).json();
    expect(own.map((c: { tenantId: string }) => c.tenantId)).toEqual([f.a.tenant.id]);
  });

  it("Kunde anlegen: nicht bei B, ohne Slug landet er bei A", async () => {
    const foreign = await customers.POST(req("/", { method: "POST", json: { firstName: "E", lastName: "M", tenantSlug: "beta" } }));
    expect(foreign.status).toBe(403);
    expect(await prisma.customer.count({ where: { tenantId: f.b.tenant.id } })).toBe(1);

    const own = await customers.POST(req("/", { method: "POST", json: { firstName: "E", lastName: "Eigen" } }));
    expect(own.status).toBe(201);
    expect((await own.json()).tenantId).toBe(f.a.tenant.id);
  });

  it("Kunde von B: lesen, ändern, löschen → 404, Datensatz unverändert", async () => {
    const id = f.b.customer.id;
    expect((await customer.GET(req("/"), idParams(id))).status).toBe(404);
    expect((await customer.PUT(req("/", { method: "PUT", json: { firstName: "Gehackt", lastName: "X" } }), idParams(id))).status).toBe(404);
    expect((await customer.DELETE(req("/", { method: "DELETE" }), idParams(id))).status).toBe(404);
    expect(await prisma.customer.findUnique({ where: { id } })).toMatchObject({ firstName: "Kunde", lastName: "beta" });
  });

  it("Mandantendaten und Leistungen von B per Slug → 403", async () => {
    expect((await tenantBySlug.GET(req("/"), slugParams("beta"))).status).toBe(403);
    expect((await services.GET(req("/"), slugParams("beta"))).status).toBe(403);
    expect((await services.POST(req("/", { method: "POST", json: { gender: "Frau", serviceTypeId: f.b.type.id, name: "X", priceSingle: 1 } }), slugParams("beta"))).status).toBe(403);
    expect((await services.PUT(req("/", { method: "PUT", json: { id: f.b.service.id, priceSingle: 1 } }), slugParams("beta"))).status).toBe(403);
    expect((await services.DELETE(req(`/?id=${f.b.service.id}`, { method: "DELETE" }), slugParams("beta"))).status).toBe(403);
    expect((await serviceTypes.GET(req("/"), slugParams("beta"))).status).toBe(403);
    expect((await serviceTypes.POST(req("/", { method: "POST", json: { name: "X" } }), slugParams("beta"))).status).toBe(403);
    expect((await serviceTypes.PUT(req("/", { method: "PUT", json: { id: f.b.type.id, name: "X" } }), slugParams("beta"))).status).toBe(403);
    expect((await serviceTypes.DELETE(req(`/?id=${f.b.type.id}`, { method: "DELETE" }), slugParams("beta"))).status).toBe(403);
  });

  it("IDs von B über den eigenen Slug → 404, nichts verändert", async () => {
    const before = await snapshot();
    expect((await services.PUT(req("/", { method: "PUT", json: { id: f.b.service.id, name: "X", priceSingle: 1 } }), slugParams("alpha"))).status).toBe(404);
    expect((await services.DELETE(req(`/?id=${f.b.service.id}`, { method: "DELETE" }), slugParams("alpha"))).status).toBe(404);
    expect((await services.POST(req("/", { method: "POST", json: { gender: "Frau", serviceTypeId: f.b.type.id, name: "X", priceSingle: 1 } }), slugParams("alpha"))).status).toBe(404);
    expect((await services.PUT(req("/", { method: "PUT", json: { id: f.a.service.id, serviceTypeId: f.b.type.id } }), slugParams("alpha"))).status).toBe(404);
    expect((await serviceTypes.PUT(req("/", { method: "PUT", json: { id: f.b.type.id, name: "X" } }), slugParams("alpha"))).status).toBe(404);
    expect((await serviceTypes.DELETE(req(`/?id=${f.b.type.id}`, { method: "DELETE" }), slugParams("alpha"))).status).toBe(404);
    expect(await snapshot()).toEqual(before);
  });

  it("Angebot im Namen von B versenden → 403, keine Mail", async () => {
    expect((await sendEmail.POST(req("/", { method: "POST", form: offerForm("beta") }))).status).toBe(403);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("Angebot ohne Slug geht im Namen des eigenen Mandanten raus", async () => {
    await prisma.customer.update({ where: { id: f.a.customer.id }, data: { email: "kunde@example.com" } });
    const offer = await prisma.offer.create({
      data: { tenantId: f.a.tenant.id, customerId: f.a.customer.id, rules: {}, lines: [], singleTotalCents: 100, subtotalCents: 100, discountBp: 0, discountCents: 0, totalCents: 100 },
    });
    expect((await sendEmail.POST(req("/", { method: "POST", form: offerForm(undefined, offer.id) }))).status).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect((sendMail.mock.calls[0] as unknown as [{ from: string }])[0].from).toMatch(/^ALPHA </);
  });

  it("Passwort ändern betrifft nur den eigenen Zugang", async () => {
    const bBefore = (await prisma.admin.findUniqueOrThrow({ where: { id: f.b.admin.id } })).password;
    const res = await changePassword.POST(req("/", { method: "POST", json: { oldPassword: PASSWORD, newPassword: "neues-passwort-a", id: f.b.admin.id, username: "admin-beta" } }));
    expect(res.status).toBe(200);
    expect((await prisma.admin.findUniqueOrThrow({ where: { id: f.b.admin.id } })).password).toBe(bBefore);
    expect((await prisma.admin.findUniqueOrThrow({ where: { id: f.a.admin.id } })).password).not.toBe(bBefore);
  });

  it("Superadmin-APIs → 403, nichts verändert", async () => {
    const before = await snapshot();
    const superRoutes = allRoutes().filter(([name]) => / (tenants|admins)$/.test(name));
    expect(superRoutes).toHaveLength(8);
    for (const [name, call] of superRoutes) {
      expect((await call()).status, name).toBe(403);
    }
    expect(await snapshot()).toEqual(before);
  });

  it("Seiten: /admin und Bereiche von B leiten auf den eigenen Rechner", async () => {
    expect(await navigationOutcome(() => SuperAdminLayout({ children: null }))).toBe("/alpha");
    expect(await navigationOutcome(() => TenantAdminLayout({ children: null, ...slugParams("beta") }))).toBe("/alpha");
    expect(await navigationOutcome(() => TenantPage(slugParams("beta")))).toBe("/alpha");
    // Eigene Bereiche öffnen normal
    expect(await navigationOutcome(() => TenantAdminLayout({ children: null, ...slugParams("alpha") }))).toBeNull();
    expect(await navigationOutcome(() => TenantPage(slugParams("alpha")))).toBeNull();
  });
});

describe("Leistungen speichern (Phase 1.3)", () => {
  beforeEach(() => as(f.a.admin.id));

  it("leere oder 0-Staffelpreise werden als null gespeichert", async () => {
    const res = await services.POST(
      req("/", { method: "POST", json: { gender: "Frau", serviceTypeId: f.a.type.id, name: "Ohne Staffel", priceSingle: 156, priceArea3: 0, priceArea5: "" } }),
      slugParams("alpha")
    );
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created).toMatchObject({ priceSingle: 156, priceArea3: null, priceArea5: null });

    const upd = await services.PUT(
      req("/", { method: "PUT", json: { id: created.id, priceSingle: 156, priceArea3: 0, priceArea5: 140 } }),
      slugParams("alpha")
    );
    expect(await upd.json()).toMatchObject({ priceArea3: null, priceArea5: 140 });
  });
});

describe("Superadmin", () => {
  beforeEach(() => as(f.superAdmin.id));

  it("darf alle Mandanten verwalten", async () => {
    expect((await tenants.GET()).status).toBe(200);
    expect((await admins.GET(req("/"))).status).toBe(200);
    expect((await customers.GET(req("/api/customers?slug=beta"))).status).toBe(200);
    expect(await navigationOutcome(() => SuperAdminLayout({ children: null }))).toBeNull();
    expect(await navigationOutcome(() => TenantAdminLayout({ children: null, ...slugParams("beta") }))).toBeNull();
  });

  it("kann keine Kunden ohne Mandant anlegen", async () => {
    const res = await customers.POST(req("/", { method: "POST", json: { firstName: "E", lastName: "M" } }));
    expect(res.status).toBe(400);
    expect(await prisma.customer.count({ where: { tenantId: null } })).toBe(0);
  });
});

describe("deaktivierter Mandant", () => {
  it("Login mit richtigem Passwort wird mit Hinweis abgelehnt", async () => {
    await expect(authorize({ username: "admin-gamma", password: PASSWORD }, {})).rejects.toThrow(DEACTIVATED_MESSAGE);
    // Falsches Passwort verrät nicht, dass der Zugang existiert
    await expect(authorize({ username: "admin-gamma", password: "falsch-123" }, {})).resolves.toBeNull();
  });

  it("aktive Mandanten können sich anmelden", async () => {
    await expect(authorize({ username: "admin-beta", password: PASSWORD }, {})).resolves.toMatchObject({ id: f.b.admin.id, tenantId: f.b.tenant.id, isSuperAdmin: false });
  });

  it("bestehende Sitzung verliert jeden Zugriff", async () => {
    as(f.c.admin.id);
    expect(await getAuth()).toBeNull();
    expect((await customers.GET(req("/api/customers"))).status).toBe(401);
    expect((await customer.GET(req("/"), idParams(f.c.customer.id))).status).toBe(401);
    expect((await services.GET(req("/"), slugParams("gamma"))).status).toBe(401);
    expect(await navigationOutcome(() => TenantAdminLayout({ children: null, ...slugParams("gamma") }))).toBe("/login");
  });

  it("Deaktivieren wirkt sofort auf eine laufende Sitzung", async () => {
    as(f.b.admin.id);
    expect((await customers.GET(req("/api/customers"))).status).toBe(200);
    await prisma.tenant.update({ where: { id: f.b.tenant.id }, data: { isActive: false } });
    try {
      expect((await customers.GET(req("/api/customers"))).status).toBe(401);
    } finally {
      await prisma.tenant.update({ where: { id: f.b.tenant.id }, data: { isActive: true } });
    }
  });
});

/** Inhalt aller Tabellen außer Zeitstempeln – zum Nachweis "nichts verändert". */
async function snapshot() {
  const strip = <T extends Record<string, unknown>>(rows: T[]) =>
    rows.map(({ updatedAt: _u, updateAt: _v, ...rest }) => rest).sort((x, y) => String(x.id).localeCompare(String(y.id)));
  return {
    tenants: strip(await prisma.tenant.findMany()),
    admins: strip(await prisma.admin.findMany()),
    customers: strip(await prisma.customer.findMany()),
    services: strip(await prisma.tenantService.findMany()),
    types: strip(await prisma.tenantServiceType.findMany()),
  };
}
