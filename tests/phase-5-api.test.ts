/**
 * Phase 5 (mit DB): Rollen, Höchstrabatt, Einladung und Passwort-Reset, 2FA für Superadmins,
 * Papierkorb, Demo-Mandanten, Kennzahlen, Tarif-Limits und Einrichtungsassistent.
 */
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ adminId: null as string | null, sessionVersion: 0 }));
vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-auth")>()),
  getServerSession: vi.fn(async () => (session.adminId ? { adminId: session.adminId, sessionVersion: session.sessionVersion, user: {} } : null)),
}));
const mails = vi.hoisted(() => ({ sent: [] as { to: string; subject: string; html: string }[], fail: false }));
vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: vi.fn(async (m: { to: string; subject: string; html: string }) => {
        if (mails.fail) return { data: null, error: { message: "down" } };
        mails.sent.push(m);
        return { data: { id: "m" }, error: null };
      }),
    };
  },
}));

import prisma from "@/lib/prisma";
import { authOptions, TWO_FACTOR_INVALID, TWO_FACTOR_REQUIRED } from "@/lib/auth";
import { getAuth } from "@/lib/authz";
import { totpAt, timeStep } from "@/lib/totp";
import * as tenants from "@/app/api/tenants/route";
import * as admins from "@/app/api/admins/route";
import * as tenantData from "@/app/api/tenants/[slug]/route";
import * as services from "@/app/api/tenants/[slug]/services/route";
import * as csvRoute from "@/app/api/tenants/[slug]/services/csv/route";
import * as vocabulary from "@/app/api/tenants/[slug]/vocabulary/route";
import * as publicSettings from "@/app/api/tenants/[slug]/public-settings/route";
import * as webhook from "@/app/api/tenants/[slug]/public-settings/webhook/route";
import * as serviceTypes from "@/app/api/tenants/[slug]/service-types/route";
import * as leadsRoute from "@/app/api/tenants/[slug]/leads/route";
import * as team from "@/app/api/tenants/[slug]/team/route";
import * as teamSettings from "@/app/api/tenants/[slug]/team/settings/route";
import * as metricsRoute from "@/app/api/tenants/[slug]/metrics/route";
import * as setup from "@/app/api/tenants/[slug]/setup/route";
import * as branding from "@/app/api/tenants/[slug]/branding/route";
import * as customers from "@/app/api/customers/route";
import * as customer from "@/app/api/customers/[id]/route";
import * as leadOffer from "@/app/api/leads/[id]/offer/route";
import * as forgot from "@/app/api/password/forgot/route";
import * as setPassword from "@/app/api/password/set/route";
import * as twoFactor from "@/app/api/account/two-factor/route";
import * as trash from "@/app/api/platform/trash/route";
import * as demos from "@/app/api/platform/demos/route";
import * as platformMetrics from "@/app/api/platform/metrics/route";
import * as plansRoute from "@/app/api/platform/plans/route";
import * as cron from "@/app/api/cron/retention/route";
import * as changePassword from "@/app/api/changePassword/route";
import OwnerOnlyLayout from "@/app/[slug]/admin/services/layout";
import SuperAdminLayout from "@/app/admin/layout";
import { findPublicTenant } from "@/lib/publicCalc";
import { purgeExpiredTenants } from "@/lib/tenantLifecycle";
import { hashToken } from "@/lib/accounts";
import { Fixture, idParams, navigationOutcome, PASSWORD, req, seed, slugParams, TEST_TOTP_SECRET } from "./helpers";

type Authorize = (c: Record<string, string>, r: unknown) => Promise<unknown>;
const authorize = (authOptions.providers[0] as unknown as { options: { authorize: Authorize } }).options.authorize;

let f: Fixture;
let staffId: string;
const as = async (id: string | null) => {
  session.adminId = id;
  session.sessionVersion = id ? (await prisma.admin.findUniqueOrThrow({ where: { id } })).sessionVersion : 0;
};
const json = async (res: Response) => ({ status: res.status, body: await res.json() });
let ip = 10;
const withIp = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `203.0.113.${++ip % 250}` },
    body: JSON.stringify(body),
  });
const tokenFromMail = (html: string) => /\/passwort\/([A-Za-z0-9_-]{43})/.exec(html)?.[1] ?? null;

beforeAll(async () => {
  f = await seed();
  staffId = (await prisma.admin.create({ data: { username: "staff-alpha", password: (await prisma.admin.findUniqueOrThrow({ where: { id: f.a.admin.id } })).password, tenantId: f.a.tenant.id, role: "staff" } })).id;
});
beforeEach(async () => {
  mails.sent = [];
  mails.fail = false;
  await prisma.rateLimit.deleteMany();
  await as(f.a.admin.id);
});
afterEach(() => {
  delete process.env.PLANS_JSON;
});

// ------------------------------------------------------------------ Rollen

describe("Rollen: Inhaber und Mitarbeiter", () => {
  it("bestehende Mandanten-Admins sind Inhaber", async () => {
    expect((await getAuth())?.role).toBe("owner");
  });

  it("Mitarbeiter: Preise, Begriffe, Online, Team, Kennzahlen, Assistent, Branding → 403", async () => {
    await as(staffId);
    const slug = slugParams("alpha");
    const calls: [string, Promise<Response>][] = [
      ["services POST", services.POST(req("/", { method: "POST", json: { gender: "Frau", serviceTypeId: f.a.type.id, name: "X", priceSingle: 1 } }), slug)],
      ["services PUT", services.PUT(req("/", { method: "PUT", json: { id: f.a.service.id, name: "Y" } }), slug)],
      ["services DELETE", services.DELETE(req(`/?id=${f.a.service.id}`, { method: "DELETE" }), slug)],
      ["services PATCH", services.PATCH(req("/", { method: "PATCH", json: { changes: [] } }), slug)],
      ["csv GET", csvRoute.GET(req("/"), slug)],
      ["csv POST", csvRoute.POST(req("/", { method: "POST", json: { csv: "" } }), slug)],
      ["types POST", serviceTypes.POST(req("/", { method: "POST", json: { name: "Z" } }), slug)],
      ["vocabulary PUT", vocabulary.PUT(req("/", { method: "PUT", json: {} }), slug)],
      ["public GET", publicSettings.GET(req("/"), slug)],
      ["public PUT", publicSettings.PUT(req("/", { method: "PUT", json: { publicEnabled: true } }), slug)],
      ["webhook", webhook.POST(req("/", { method: "POST", json: {} }), slug)],
      ["team GET", team.GET(req("/"), slug)],
      ["team POST", team.POST(req("/", { method: "POST", json: { email: "x@example.de", role: "staff" } }), slug)],
      ["discount", teamSettings.PUT(req("/", { method: "PUT", json: { maxDiscountStaff: 50 } }), slug)],
      ["metrics", metricsRoute.GET(req("/"), slug)],
      ["setup", setup.GET(req("/"), slug)],
      ["branding", branding.PUT(req("/", { method: "PUT", json: { mainColor: "#000000" } }), slug)],
    ];
    for (const [name, p] of calls) expect((await p).status, name).toBe(403);
    expect(await prisma.tenantService.count({ where: { name: "Y" } })).toBe(0);
  });

  it("Mitarbeiter: Rechner-Daten, Kunden und Anfragen erlaubt; Service-Liste lesen erlaubt", async () => {
    await as(staffId);
    expect((await tenantData.GET(req("/"), slugParams("alpha"))).status).toBe(200);
    expect((await leadsRoute.GET(req("/"), slugParams("alpha"))).status).toBe(200);
    expect((await services.GET(req("/"), slugParams("alpha"))).status).toBe(200);
    const res = await customers.POST(req("/", { method: "POST", json: { firstName: "M", lastName: "A", tenantSlug: "alpha", serviceIds: [f.a.service.id] } }));
    expect(res.status).toBe(201);
  });

  it("Mitarbeiter: Inhaber-Seiten leiten zum Rechner um; fremde Mandanten weiterhin gesperrt", async () => {
    await as(staffId);
    const layout = () => OwnerOnlyLayout({ children: null, params: Promise.resolve({ slug: "alpha" }) });
    expect(await navigationOutcome(layout)).toBe("/alpha");
    expect((await customers.POST(req("/", { method: "POST", json: { firstName: "M", lastName: "B", tenantSlug: "beta" } }))).status).toBe(403);
    await as(f.a.admin.id);
    expect(await navigationOutcome(layout)).toBeNull();
  });
});

describe("Höchstrabatt je Rolle", () => {
  it("nur Superadmin setzt den Inhaber-Rabatt; Inhaber setzt den Mitarbeiter-Rabatt", async () => {
    expect((await teamSettings.PUT(req("/", { method: "PUT", json: { maxDiscountOwner: 20 } }), slugParams("alpha"))).status).toBe(403);
    expect((await teamSettings.PUT(req("/", { method: "PUT", json: { maxDiscountStaff: 101 } }), slugParams("alpha"))).status).toBe(400);
    expect((await json(await teamSettings.PUT(req("/", { method: "PUT", json: { maxDiscountStaff: 10 } }), slugParams("alpha")))).body).toEqual({ maxDiscountStaff: 10, maxDiscountOwner: null });
    await as(f.superAdmin.id);
    expect((await teamSettings.PUT(req("/", { method: "PUT", json: { maxDiscountOwner: 20 } }), slugParams("alpha"))).status).toBe(200);
  });

  it("Server erzwingt den Höchstrabatt beim Kunden-Angebot (POST/PUT) und beim Anfrage-Angebot", async () => {
    const create = (discountPercent: number) =>
      customers.POST(req("/", { method: "POST", json: { firstName: "R", lastName: String(discountPercent), tenantSlug: "alpha", serviceIds: [f.a.service.id], discountPercent } }));
    await as(staffId);
    const tooMuch = await json(await create(15));
    expect(tooMuch).toEqual({ status: 403, body: { error: "Ihr Höchstrabatt beträgt 10 %" } });
    expect((await create(10)).status).toBe(201);
    await as(f.a.admin.id);
    expect((await create(25)).status).toBe(403);
    const owners = await json(await create(20));
    expect(owners.status).toBe(201);
    // Mitarbeiter ändert die Auswahl eines Kunden mit 20 % (vom Inhaber gewährt): bleibt erlaubt …
    await as(staffId);
    const keep = await customer.PUT(req("/", { method: "PUT", json: { serviceIds: [f.a.service.id] } }), idParams(owners.body.id));
    expect(keep.status).toBe(200);
    // … aber selbst erhöhen oder neu setzen über der Grenze nicht
    expect((await customer.PUT(req("/", { method: "PUT", json: { discountPercent: 12, serviceIds: [f.a.service.id] } }), idParams(owners.body.id))).status).toBe(403);
    expect((await customer.PUT(req("/", { method: "PUT", json: { discountPercent: 5, serviceIds: [f.a.service.id] } }), idParams(owners.body.id))).status).toBe(200);

    const lead = await prisma.lead.create({ data: { tenantId: f.a.tenant.id, name: "L", email: "l@example.de", consentAt: new Date() } });
    expect((await leadOffer.POST(req("/", { method: "POST", json: { serviceIds: [f.a.service.id], discountPercent: 11 } }), idParams(lead.id))).status).toBe(403);
    expect((await leadOffer.POST(req("/", { method: "POST", json: { serviceIds: [f.a.service.id], discountPercent: 10 } }), idParams(lead.id))).status).toBe(201);
    // Superadmin ohne Grenze
    await as(f.superAdmin.id);
    expect((await create(90)).status).toBe(201);
  });
});

// ------------------------------------------------------------------ Einladung und Passwort-Reset

describe("Einladung per E-Mail", () => {
  it("Inhaber lädt ein → Zugang ohne Login, Link setzt Passwort, Link nur einmal", async () => {
    const res = await json(await team.POST(req("/", { method: "POST", json: { email: " Neu@Example.de ", role: "staff" } }), slugParams("alpha")));
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ ok: true, mailSent: true, member: { username: "neu@example.de", email: "neu@example.de", role: "staff" } });
    expect(mails.sent).toHaveLength(1);
    expect(mails.sent[0]).toMatchObject({ to: "neu@example.de", subject: "Einladung zu ALPHA" });
    const token = tokenFromMail(mails.sent[0].html)!;
    expect(token).toBeTruthy();
    // Token liegt nur als Hash in der DB
    expect(await prisma.authToken.count({ where: { tokenHash: token } })).toBe(0);
    expect(await prisma.authToken.count({ where: { tokenHash: hashToken(token), kind: "invite" } })).toBe(1);

    // Vor dem Setzen: kein Login, auch nicht mit irgendeinem Passwort
    await expect(authorize({ username: "neu@example.de", password: "irgendwas-1" }, {})).resolves.toBeNull();
    expect((await setPassword.POST(withIp("/", { token, password: "kurz" }))).status).toBe(400);
    expect((await json(await setPassword.POST(withIp("/", { token, password: "neues-passwort-1" })))).body).toEqual({ success: true, username: "neu@example.de" });
    expect((await setPassword.POST(withIp("/", { token, password: "noch-eins-123" }))).status).toBe(400);
    await expect(authorize({ username: "neu@example.de", password: "neues-passwort-1" }, {})).resolves.toMatchObject({ tenantId: f.a.tenant.id });
    // Login auch mit E-Mail in anderer Schreibweise
    await expect(authorize({ username: "NEU@example.de", password: "neues-passwort-1" }, {})).resolves.toMatchObject({ tenantId: f.a.tenant.id });
    const admin = await prisma.admin.findFirstOrThrow({ where: { email: "neu@example.de" } });
    expect(admin.invitedAt).toBeNull();
    expect(admin.lastLoginAt).not.toBeNull();
  });

  it("doppelte E-Mail 409, ungültige Rolle 400; ohne Mailversand bekommt der Inhaber den Link", async () => {
    expect((await team.POST(req("/", { method: "POST", json: { email: "neu@example.de", role: "staff" } }), slugParams("alpha"))).status).toBe(409);
    expect((await team.POST(req("/", { method: "POST", json: { email: "x@example.de", role: "admin" } }), slugParams("alpha"))).status).toBe(400);
    mails.fail = true;
    const res = await json(await team.POST(req("/", { method: "POST", json: { email: "ohne-mail@example.de", role: "owner" } }), slugParams("alpha")));
    expect(res.body).toMatchObject({ mailSent: false });
    expect(res.body.link).toMatch(/\/passwort\/[A-Za-z0-9_-]{43}$/);
  });

  it("erneut senden macht den alten Link ungültig; abgelaufene Links gelten nicht", async () => {
    const member = await prisma.admin.findFirstOrThrow({ where: { email: "ohne-mail@example.de" } });
    const old = (await json(await team.POST(req("/", { method: "POST", json: { action: "resend", id: member.id } }), slugParams("alpha")))).body;
    const oldToken = tokenFromMail(mails.sent[0].html)!;
    expect(old.mailSent).toBe(true);
    await team.POST(req("/", { method: "POST", json: { action: "resend", id: member.id } }), slugParams("alpha"));
    const newToken = tokenFromMail(mails.sent[1].html)!;
    expect((await setPassword.POST(withIp("/", { token: oldToken, password: "passwort-alt-1" }))).status).toBe(400);
    await prisma.authToken.updateMany({ where: { tokenHash: hashToken(newToken) }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await setPassword.POST(withIp("/", { token: newToken, password: "passwort-neu-1" }))).status).toBe(400);
  });

  it("fremder Mandant kann Zugänge von alpha weder ändern noch löschen", async () => {
    await as(f.b.admin.id);
    expect((await team.PATCH(req("/", { method: "PATCH", json: { id: staffId, role: "owner" } }), slugParams("beta"))).status).toBe(404);
    expect((await team.DELETE(req(`/?id=${staffId}`, { method: "DELETE" }), slugParams("beta"))).status).toBe(404);
    expect((await team.GET(req("/"), slugParams("alpha"))).status).toBe(403);
  });
});

describe("Team-Regeln", () => {
  it("Rollenwechsel beendet die Sitzungen des Zugangs", async () => {
    const member = await prisma.admin.findFirstOrThrow({ where: { email: "neu@example.de" } });
    await as(member.id);
    expect(await getAuth()).not.toBeNull();
    const staleVersion = session.sessionVersion;
    await as(f.a.admin.id);
    expect((await team.PATCH(req("/", { method: "PATCH", json: { id: member.id, role: "owner" } }), slugParams("alpha"))).status).toBe(200);
    session.adminId = member.id;
    session.sessionVersion = staleVersion;
    expect(await getAuth()).toBeNull();
    await as(member.id);
    expect((await getAuth())?.role).toBe("owner");
  });

  it("der letzte Inhaber bleibt; sich selbst entfernen geht nicht", async () => {
    await as(f.b.admin.id);
    const own = await json(await team.PATCH(req("/", { method: "PATCH", json: { id: f.b.admin.id, role: "staff" } }), slugParams("beta")));
    expect(own).toEqual({ status: 409, body: { error: "Es muss mindestens ein Inhaber bleiben" } });
    expect((await team.DELETE(req(`/?id=${f.b.admin.id}`, { method: "DELETE" }), slugParams("beta"))).status).toBe(400);
  });

  it("Tarif-Limit für Zugänge (offene Einladungen zählen mit)", async () => {
    process.env.PLANS_JSON = JSON.stringify({ klein: { label: "Klein", limits: { team: 1 } } });
    await prisma.tenant.update({ where: { id: f.b.tenant.id }, data: { plan: "klein" } });
    await as(f.b.admin.id);
    const res = await json(await team.POST(req("/", { method: "POST", json: { email: "zwei@example.de", role: "staff" } }), slugParams("beta")));
    expect(res).toEqual({ status: 403, body: { error: "Ihr Tarif erlaubt höchstens 1 Zugänge." } });
    await prisma.tenant.update({ where: { id: f.b.tenant.id }, data: { plan: "standard" } });
  });
});

describe("Kein Master-Passwort", () => {
  it("ein gesetztes MASTER_PASSWORD öffnet weder Login noch Passwortänderung", async () => {
    process.env.MASTER_PASSWORD = "generalschluessel-1";
    try {
      await expect(authorize({ username: "admin-alpha", password: "generalschluessel-1" }, {})).resolves.toBeNull();
      const res = await changePassword.POST(req("/", { method: "POST", json: { oldPassword: "generalschluessel-1", newPassword: "uebernommen-1" } }));
      expect(res.status).toBe(401);
      await expect(authorize({ username: "admin-alpha", password: PASSWORD }, {})).resolves.toMatchObject({ id: f.a.admin.id });
    } finally {
      delete process.env.MASTER_PASSWORD;
      await prisma.admin.update({ where: { id: f.a.admin.id }, data: { failedLogins: 0, lockedUntil: null } });
    }
  });
});

describe("Passwort vergessen", () => {
  it("Link an hinterlegte E-Mail; gleiche Antwort für unbekannte Zugänge; Reset hebt Sperre auf und beendet Sitzungen", async () => {
    await prisma.admin.update({ where: { id: f.a.admin.id }, data: { email: "inhaber@alpha.de", failedLogins: 0, lockedUntil: new Date(Date.now() + 600_000) } });
    const known = await json(await forgot.POST(withIp("/", { login: "admin-alpha" })));
    const unknown = await json(await forgot.POST(withIp("/", { login: "gibt-es-nicht" })));
    const noEmail = await json(await forgot.POST(withIp("/", { login: "admin-beta" })));
    expect(known).toEqual(unknown);
    expect(noEmail).toEqual(unknown);
    expect(mails.sent.map((m) => m.to)).toEqual(["inhaber@alpha.de"]);
    const token = tokenFromMail(mails.sent[0].html)!;
    const before = (await prisma.admin.findUniqueOrThrow({ where: { id: f.a.admin.id } })).sessionVersion;
    expect((await setPassword.POST(withIp("/", { token, password: "frisch-gesetzt-1" }))).status).toBe(200);
    const after = await prisma.admin.findUniqueOrThrow({ where: { id: f.a.admin.id } });
    expect(after).toMatchObject({ lockedUntil: null, failedLogins: 0, sessionVersion: before + 1 });
    await expect(authorize({ username: "admin-alpha", password: "frisch-gesetzt-1" }, {})).resolves.toMatchObject({ id: f.a.admin.id });
    // alte Sitzung (vorherige Version) ist ungültig
    session.adminId = f.a.admin.id;
    session.sessionVersion = before;
    expect(await getAuth()).toBeNull();
    await prisma.admin.update({ where: { id: f.a.admin.id }, data: { password: (await prisma.admin.findUniqueOrThrow({ where: { id: f.b.admin.id } })).password } });
  });

  it("Rate-Limit je Login und deaktivierte Mandanten bekommen keinen Link", async () => {
    for (let i = 0; i < 3; i++) expect((await forgot.POST(withIp("/", { login: "admin-alpha" }))).status).toBe(200);
    expect((await forgot.POST(withIp("/", { login: "admin-alpha" }))).status).toBe(429);
    await prisma.admin.update({ where: { id: f.c.admin.id }, data: { email: "gamma@example.de" } });
    mails.sent = [];
    await forgot.POST(withIp("/", { login: "gamma@example.de" }));
    expect(mails.sent).toHaveLength(0);
  });
});

// ------------------------------------------------------------------ 2FA

describe("Zwei-Faktor-Anmeldung für Superadmins", () => {
  const code = (offset = 0) => totpAt(TEST_TOTP_SECRET, timeStep() + offset);

  it("Passwort allein reicht nicht; falscher Code zählt als Fehlversuch; richtiger Code nur einmal", async () => {
    await prisma.admin.update({ where: { id: f.superAdmin.id }, data: { totpLastStep: null, failedLogins: 0 } });
    await expect(authorize({ username: "super", password: PASSWORD }, {})).rejects.toThrow(TWO_FACTOR_REQUIRED);
    await expect(authorize({ username: "super", password: "falsch-123", code: code() }, {})).resolves.toBeNull();
    await expect(authorize({ username: "super", password: PASSWORD, code: "000000" === code() ? "111111" : "000000" }, {})).rejects.toThrow(TWO_FACTOR_INVALID);
    expect((await prisma.admin.findUniqueOrThrow({ where: { id: f.superAdmin.id } })).failedLogins).toBe(2);
    await expect(authorize({ username: "super", password: PASSWORD, code: code() }, {})).resolves.toMatchObject({ isSuperAdmin: true });
    expect((await prisma.admin.findUniqueOrThrow({ where: { id: f.superAdmin.id } })).failedLogins).toBe(0);
    // derselbe Code ein zweites Mal → abgelehnt
    await expect(authorize({ username: "super", password: PASSWORD, code: code() }, {})).rejects.toThrow(TWO_FACTOR_INVALID);
  });

  it("Superadmin ohne 2FA: nur die Einrichtung ist erreichbar", async () => {
    const pending = await prisma.admin.create({ data: { username: "super-neu", password: (await prisma.admin.findUniqueOrThrow({ where: { id: f.superAdmin.id } })).password } });
    await as(pending.id);
    expect((await getAuth())?.twoFactorPending).toBe(true);
    const blocked = await json(await tenants.GET());
    expect(blocked).toEqual({ status: 403, body: { error: "Bitte zuerst die Zwei-Faktor-Anmeldung einrichten", code: "2FA_SETUP_REQUIRED" } });
    expect((await tenantData.GET(req("/"), slugParams("alpha"))).status).toBe(403);
    expect((await customers.GET(req("/api/customers"))).status).toBe(403);
    expect(await navigationOutcome(() => SuperAdminLayout({ children: null }))).toBe("/konto/sicherheit");

    // Einrichtung: start → confirm mit falschem, dann richtigem Code
    const start = await json(await twoFactor.POST(req("/", { method: "POST", json: { action: "start" } })));
    expect(start.body.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(start.body.uri).toContain("super-neu");
    expect(start.body.qr).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(Buffer.from(start.body.qr.split(",")[1], "base64").toString()).toContain("<svg");
    const stored = await prisma.admin.findUniqueOrThrow({ where: { id: pending.id } });
    expect(stored.totpSecret).not.toContain(start.body.secret);
    expect((await twoFactor.POST(req("/", { method: "POST", json: { action: "confirm", code: "12345" } }))).status).toBe(400);
    const confirmed = await json(await twoFactor.POST(req("/", { method: "POST", json: { action: "confirm", code: totpAt(start.body.secret, timeStep()) } })));
    expect(confirmed.body.recoveryCodes).toHaveLength(10);
    expect((await tenants.GET()).status).toBe(200);

    // Login mit Wiederherstellungscode genau einmal
    const recovery = confirmed.body.recoveryCodes[0];
    await expect(authorize({ username: "super-neu", password: PASSWORD, code: recovery }, {})).resolves.toMatchObject({ isSuperAdmin: true });
    await expect(authorize({ username: "super-neu", password: PASSWORD, code: recovery }, {})).rejects.toThrow(TWO_FACTOR_INVALID);
    expect((await prisma.admin.findUniqueOrThrow({ where: { id: pending.id } })).recoveryCodes).toHaveLength(9);

    // Neu einrichten nur mit Passwort und aktuellem Code; danach wieder Pflicht und alte Sitzung beendet
    expect((await twoFactor.POST(req("/", { method: "POST", json: { action: "reset", password: "falsch", code: totpAt(start.body.secret, timeStep() + 1) } }))).status).toBe(401);
    expect((await twoFactor.POST(req("/", { method: "POST", json: { action: "reset", password: PASSWORD, code: totpAt(start.body.secret, timeStep() + 1) } }))).status).toBe(200);
    expect(await getAuth()).toBeNull();
    await as(pending.id);
    expect((await getAuth())?.twoFactorPending).toBe(true);
  });

  it("Mandanten-Admins brauchen keinen Code; 2FA-Seite nur für Superadmins", async () => {
    await expect(authorize({ username: "admin-beta", password: PASSWORD }, {})).resolves.toMatchObject({ tenantId: f.b.tenant.id });
    await as(f.b.admin.id);
    expect((await twoFactor.GET()).status).toBe(403);
  });

  it("Superadmin setzt die 2FA eines anderen zurück, nicht die eigene", async () => {
    await as(f.superAdmin.id);
    const other = await prisma.admin.findFirstOrThrow({ where: { username: "super-neu" } });
    expect((await admins.PUT(req("/", { method: "PUT", json: { id: f.superAdmin.id, resetTwoFactor: true } }))).status).toBe(400);
    expect((await admins.PUT(req("/", { method: "PUT", json: { id: other.id, resetTwoFactor: true } }))).status).toBe(200);
    const listed = (await json(await admins.GET(req("/api/admins")))).body as Record<string, unknown>[];
    expect(listed.every((a) => !("password" in a) && !("totpSecret" in a) && !("recoveryCodes" in a))).toBe(true);
  });
});

// ------------------------------------------------------------------ Papierkorb

describe("Mandanten löschen: Papierkorb mit Frist", () => {
  let delId: string;
  beforeAll(async () => {
    await as(f.superAdmin.id);
    const res = await json(await tenants.POST(req("/", { method: "POST", json: { name: "Lösch Mich", slug: "loesch-mich", industry: "cleaning", adminUsername: "admin-loesch", adminPassword: PASSWORD } })));
    delId = res.body.id;
    await prisma.tenant.update({ where: { id: delId }, data: { publicEnabled: true, isActive: true } });
    await prisma.customer.create({ data: { tenantId: delId, firstName: "K", lastName: "L" } });
  });
  beforeEach(() => as(f.superAdmin.id));

  it("nur mit exakt eingetipptem Namen; danach gesperrt, unsichtbar und mit Frist", async () => {
    expect((await tenants.DELETE(new NextRequest(`http://localhost/api/tenants?id=${delId}`, { method: "DELETE" }))).status).toBe(400);
    const wrong = new NextRequest(`http://localhost/api/tenants?id=${delId}`, { method: "DELETE", body: JSON.stringify({ confirmName: "lösch mich" }) });
    expect((await tenants.DELETE(wrong)).status).toBe(400);
    const admin = await prisma.admin.findFirstOrThrow({ where: { username: "admin-loesch" } });
    await as(admin.id);
    expect(await getAuth()).not.toBeNull();
    await as(f.superAdmin.id);
    const ok = await json(await tenants.DELETE(new NextRequest(`http://localhost/api/tenants?id=${delId}`, { method: "DELETE", body: JSON.stringify({ confirmName: " Lösch Mich " }) })));
    expect(ok.status).toBe(200);
    expect(new Date(ok.body.purgeAfter).getTime() - new Date(ok.body.deletedAt).getTime()).toBe(30 * 86_400_000);

    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: delId } });
    expect(t).toMatchObject({ isActive: false, activeBeforeDelete: true });
    expect(await findPublicTenant("loesch-mich")).toBeNull();
    const list = (await json(await tenants.GET())).body as { id: string }[];
    expect(list.some((x) => x.id === delId)).toBe(false);
    expect(((await json(await trash.GET())).body as { id: string }[]).map((x) => x.id)).toEqual([delId]);
    // Admin des Mandanten: Sitzung sofort ungültig, Login gesperrt
    session.adminId = admin.id;
    expect(await getAuth()).toBeNull();
    // Bearbeiten im Papierkorb nicht möglich, Daten noch da
    await as(f.superAdmin.id);
    expect((await tenants.PUT(req("/", { method: "PUT", json: { id: delId, isActive: true } }))).status).toBe(409);
    expect(await prisma.customer.count({ where: { tenantId: delId } })).toBe(1);
  });

  it("Wiederherstellen stellt den vorherigen Zustand her", async () => {
    expect((await json(await trash.POST(req("/", { method: "POST", json: { id: delId, action: "restore" } })))).body).toEqual({ success: true, isActive: true });
    expect(await findPublicTenant("loesch-mich")).not.toBeNull();
    expect((await trash.POST(req("/", { method: "POST", json: { id: delId, action: "restore" } }))).status).toBe(404);
  });

  it("endgültig: sofort nur mit Namen, sonst durch den Zeitplan nach Ablauf der Frist", async () => {
    await tenants.DELETE(new NextRequest(`http://localhost/api/tenants?id=${delId}`, { method: "DELETE", body: JSON.stringify({ confirmName: "Lösch Mich" }) }));
    expect((await trash.POST(req("/", { method: "POST", json: { id: delId, action: "purge", confirmName: "falsch" } }))).status).toBe(400);
    expect(await purgeExpiredTenants(new Date())).toBe(0);
    expect(await purgeExpiredTenants(new Date(Date.now() + 31 * 86_400_000))).toBe(1);
    expect(await prisma.tenant.count({ where: { id: delId } })).toBe(0);
    expect(await prisma.customer.count({ where: { tenantId: delId } })).toBe(0);
    expect(await prisma.admin.count({ where: { username: "admin-loesch" } })).toBe(0);
  });

  it("Zeitplan räumt Mandanten und alte Einmal-Links mit auf", async () => {
    process.env.CRON_SECRET = "cron-test";
    const res = await json(await cron.GET(new Request("http://localhost/api/cron/retention", { headers: { authorization: "Bearer cron-test" } })));
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("tenantsPurged", 0);
    expect(res.body).toHaveProperty("authTokens");
    delete process.env.CRON_SECRET;
  });

  it("nur Superadmins", async () => {
    await as(f.a.admin.id);
    expect((await trash.GET()).status).toBe(403);
    expect((await tenants.DELETE(new NextRequest(`http://localhost/api/tenants?id=${f.b.tenant.id}`, { method: "DELETE", body: JSON.stringify({ confirmName: "BETA" }) }))).status).toBe(403);
  });
});

// ------------------------------------------------------------------ Demos

describe("Demo-Mandanten je Branche", () => {
  beforeEach(() => as(f.superAdmin.id));

  it("anlegen, benutzen, zurücksetzen", async () => {
    const created = await json(await demos.POST(req("/", { method: "POST", json: { industry: "auto" } })));
    expect(created.status).toBe(201);
    const demo = await prisma.tenant.findUniqueOrThrow({ where: { slug: "demo-auto" } });
    expect(demo).toMatchObject({ isDemo: true, publicEnabled: true, industry: "auto", dimensionLabel: "Fahrzeugklasse" });
    const count = await prisma.tenantService.count({ where: { tenantId: demo.id } });
    expect(created.body.services).toBe(count);
    expect(await prisma.tenantService.count({ where: { tenantId: demo.id, isExample: false } })).toBe(0);

    // Benutzen: Kunde, geänderter Preis, gelöschte Leistung, andere Begriffe
    const s = await prisma.tenantService.findFirstOrThrow({ where: { tenantId: demo.id } });
    await prisma.tenantService.update({ where: { id: s.id }, data: { priceSingle: 1, isExample: false } });
    await prisma.customer.create({ data: { tenantId: demo.id, firstName: "D", lastName: "E" } });
    await prisma.lead.create({ data: { tenantId: demo.id, name: "L", email: "l@example.de", consentAt: new Date() } });
    await prisma.tenant.update({ where: { id: demo.id }, data: { dimensionLabel: "Geändert", mainColor: "#123456" } });

    const reset = await json(await demos.POST(req("/", { method: "POST", json: { industry: "auto" } })));
    expect(reset).toMatchObject({ status: 200, body: { created: false, services: count } });
    const after = await prisma.tenant.findUniqueOrThrow({ where: { id: demo.id } });
    expect(after).toMatchObject({ dimensionLabel: "Fahrzeugklasse", mainColor: "#059669" });
    expect(await prisma.customer.count({ where: { tenantId: demo.id } })).toBe(0);
    expect(await prisma.lead.count({ where: { tenantId: demo.id } })).toBe(0);
    expect(await prisma.tenantService.count({ where: { tenantId: demo.id, isExample: true } })).toBe(count);
    expect(await prisma.serviceCondition.count({ where: { tenantId: demo.id } })).toBeGreaterThan(0);
  });

  it("Liste aller Branchen ohne 'Eigene Branche'; fremder Slug wird nicht überschrieben", async () => {
    const list = (await json(await demos.GET())).body as { industry: string; tenant: unknown }[];
    expect(list.map((d) => d.industry)).not.toContain("custom");
    expect(list.find((d) => d.industry === "auto")?.tenant).toMatchObject({ isDemo: true });
    await prisma.tenant.create({ data: { slug: "demo-cleaning", name: "Echt" } });
    expect((await demos.POST(req("/", { method: "POST", json: { industry: "cleaning" } }))).status).toBe(409);
    expect((await demos.POST(req("/", { method: "POST", json: { industry: "custom" } }))).status).toBe(400);
    // normale Mandanten dürfen keinen demo-Slug bekommen
    expect((await tenants.POST(req("/", { method: "POST", json: { name: "X", slug: "demo-x" } }))).status).toBe(400);
  });

  it("Demos haben keine Tarif-Limits", async () => {
    process.env.PLANS_JSON = JSON.stringify({ mini: { label: "Mini", limits: { services: 1, publicCalculator: false } } });
    const demo = await prisma.tenant.update({ where: { slug: "demo-auto" }, data: { plan: "mini" } });
    expect(await findPublicTenant("demo-auto")).not.toBeNull();
    await prisma.tenant.update({ where: { id: demo.id }, data: { plan: "standard" } });
  });
});

// ------------------------------------------------------------------ Kennzahlen

describe("Kennzahlen", () => {
  beforeAll(async () => {
    const base = { rules: {}, lines: [], singleTotalCents: 0, subtotalCents: 0, discountBp: 0, discountCents: 0 };
    await prisma.offer.createMany({
      data: [
        { ...base, tenantId: f.b.tenant.id, totalCents: 10_000, sentAt: new Date(), acceptedAt: new Date() },
        { ...base, tenantId: f.b.tenant.id, totalCents: 30_000 },
        { ...base, tenantId: f.b.tenant.id, totalCents: 99_999, createdAt: new Date(Date.now() - 60 * 86_400_000) },
      ],
    });
    const lead = (status: string, source = "page") => ({ tenantId: f.b.tenant.id, name: "L", email: "l@example.de", consentAt: new Date(), status, source });
    await prisma.lead.createMany({ data: [lead("won"), lead("won", "widget"), lead("lost"), lead("new")] });
  });

  it("Inhaber sieht nur den eigenen Mandanten, Zeitraum wirkt", async () => {
    await as(f.b.admin.id);
    const m = (await json(await metricsRoute.GET(req("/?days=30"), slugParams("beta")))).body;
    expect(m.offers).toEqual({ count: 2, totalCents: 40_000, averageCents: 20_000, accepted: 1, sent: 1 });
    expect(m.leads).toMatchObject({ count: 4, won: 2, widget: 1, byStatus: { new: 1, contacted: 0, appointment: 0, won: 2, lost: 1 } });
    expect(m.leads.winRate).toBeCloseTo(2 / 3);
    const year = (await json(await metricsRoute.GET(req("/?days=365"), slugParams("beta")))).body;
    expect(year.offers.count).toBe(3);
    // ungültiger Zeitraum → 30
    expect((await json(await metricsRoute.GET(req("/?days=5"), slugParams("beta")))).body.days).toBe(30);
    expect((await metricsRoute.GET(req("/"), slugParams("alpha"))).status).toBe(403);
    // keine Kundendaten in den Kennzahlen
    expect(JSON.stringify(m)).not.toMatch(/l@example\.de|Kunde/);
  });

  it("Plattform-Übersicht: Summen ohne Demo-Mandanten, ohne Papierkorb", async () => {
    await as(f.superAdmin.id);
    const demo = await prisma.tenant.findUniqueOrThrow({ where: { slug: "demo-auto" } });
    await prisma.offer.create({ data: { rules: {}, lines: [], singleTotalCents: 0, subtotalCents: 0, discountBp: 0, discountCents: 0, tenantId: demo.id, totalCents: 777_777 } });
    const data = (await json(await platformMetrics.GET(req("/?days=30")))).body;
    const realOffers = data.rows.filter((r: { tenant: { isDemo: boolean } }) => !r.tenant.isDemo).reduce((a: number, r: { metrics: { offers: { totalCents: number } } }) => a + r.metrics.offers.totalCents, 0);
    expect(data.totals.offerTotalCents).toBe(realOffers);
    expect(data.rows.some((r: { tenant: { slug: string } }) => r.tenant.slug === "demo-auto")).toBe(true);
    await as(f.a.admin.id);
    expect((await platformMetrics.GET(req("/"))).status).toBe(403);
  });
});

// ------------------------------------------------------------------ Tarife

describe("Tarif-Limits", () => {
  it("Leistungen, Online-Rechner und Webhook je Tarif; Standard ohne Limits", async () => {
    process.env.PLANS_JSON = JSON.stringify({ mini: { label: "Mini", monthlyPriceCents: 900, limits: { services: 1, publicCalculator: false, webhook: false } } });
    await as(f.superAdmin.id);
    expect((await tenants.PUT(req("/", { method: "PUT", json: { id: f.b.tenant.id, plan: "gibt-es-nicht" } }))).status).toBe(400);
    expect((await tenants.PUT(req("/", { method: "PUT", json: { id: f.b.tenant.id, plan: "mini" } }))).status).toBe(200);
    const plans = (await json(await plansRoute.GET())).body as { key: string }[];
    expect(plans.map((p) => p.key)).toEqual(["standard", "mini"]);

    await as(f.b.admin.id);
    const add = await json(await services.POST(req("/", { method: "POST", json: { gender: "Frau", serviceTypeId: f.b.type.id, name: "Zwei", priceSingle: 5 } }), slugParams("beta")));
    expect(add).toEqual({ status: 403, body: { error: "Ihr Tarif erlaubt höchstens 1 Leistungen." } });
    const csv = (await (await csvRoute.GET(req("/"), slugParams("beta"))).text()).replace(/^\uFEFF/, "");
    const header = csv.split(/\r?\n/)[0];
    const extra = `${csv.trim()}\n${header.split(";").map((h, i) => (i === 0 ? "" : h === "Name" ? "Neu per CSV" : "")).join(";")}`;
    const imported = await csvRoute.POST(req("/", { method: "POST", json: { csv: extra, apply: true } }), slugParams("beta"));
    expect([400, 403]).toContain(imported.status);
    expect(await prisma.tenantService.count({ where: { tenantId: f.b.tenant.id } })).toBe(1);

    const pub = await json(await publicSettings.PUT(req("/", { method: "PUT", json: { publicEnabled: true } }), slugParams("beta")));
    expect(pub).toEqual({ status: 403, body: { error: "Der öffentliche Rechner ist in Ihrem Tarif nicht enthalten." } });
    expect((await publicSettings.PUT(req("/", { method: "PUT", json: { webhookUrl: "https://example.com/hook" } }), slugParams("beta"))).status).toBe(403);
    // Bereits eingeschaltet und dann herabgestuft → öffentlich nicht mehr erreichbar
    await prisma.tenant.update({ where: { id: f.b.tenant.id }, data: { publicEnabled: true } });
    expect(await findPublicTenant("beta")).toBeNull();
    await prisma.tenant.update({ where: { id: f.b.tenant.id }, data: { plan: "standard" } });
    expect(await findPublicTenant("beta")).not.toBeNull();
    await prisma.tenant.update({ where: { id: f.b.tenant.id }, data: { publicEnabled: false } });
  });
});

// ------------------------------------------------------------------ Einrichtungsassistent

describe("Einrichtungsassistent", () => {
  let slug: string;
  let ownerId: string;
  beforeAll(async () => {
    await as(f.superAdmin.id);
    const res = await json(await tenants.POST(req("/", { method: "POST", json: { name: "Neu GmbH", slug: "neu-gmbh", industry: "beauty", adminUsername: "admin-neu", adminPassword: PASSWORD } })));
    slug = res.body.slug;
    expect(res.body.setupCompletedAt).toBeNull();
    ownerId = (await prisma.admin.findFirstOrThrow({ where: { username: "admin-neu" } })).id;
  });
  beforeEach(() => as(ownerId));

  it("Stand und Prüfliste: Beispielpreise und Kontakt fehlen → nicht veröffentlichbar", async () => {
    const state = (await json(await setup.GET(req("/"), slugParams(slug)))).body;
    expect(state).toMatchObject({ completed: false, industry: "beauty", canChangeIndustry: true, canPublish: false });
    expect(state.checks.filter((c: { ok: boolean; required: boolean }) => c.required && !c.ok).map((c: { key: string }) => c.key)).toEqual(["examples", "contact"]);
    const blocked = await json(await setup.POST(req("/", { method: "POST", json: { action: "complete", publish: true } }), slugParams(slug)));
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatch(/Beispielpreise/);
  });

  it("Branche wechseln ersetzt Begriffe und Beispiel-Leistungen", async () => {
    const res = await json(await setup.POST(req("/", { method: "POST", json: { action: "industry", industry: "moving" } }), slugParams(slug)));
    expect(res.status).toBe(200);
    const t = await prisma.tenant.findUniqueOrThrow({ where: { slug } });
    expect(t.industry).toBe("moving");
    expect(await prisma.tenantService.count({ where: { tenantId: t.id } })).toBe(res.body.services);
    expect(await prisma.tenantService.count({ where: { tenantId: t.id, gender: "Frau" } })).toBe(0);
    expect((await setup.POST(req("/", { method: "POST", json: { action: "industry", industry: "nope" } }), slugParams(slug))).status).toBe(400);
  });

  it("Branding: Inhaber setzt Farben und Kontakt; ungültige Werte abgelehnt", async () => {
    expect((await branding.PUT(req("/", { method: "PUT", json: { mainColor: "rot" } }), slugParams(slug))).status).toBe(400);
    expect((await branding.PUT(req("/", { method: "PUT", json: { website: "javascript:alert(1)" } }), slugParams(slug))).status).toBe(400);
    expect((await branding.PUT(req("/", { method: "PUT", json: { logoUrl: "data:text/html;base64,PGI+" } }), slugParams(slug))).status).toBe(400);
    const ok = await json(await branding.PUT(req("/", { method: "PUT", json: { mainColor: "#AA0000", contactEmail: "Info@Neu.de", website: "https://neu.de" } }), slugParams(slug)));
    expect(ok.body).toMatchObject({ mainColor: "#aa0000", contactEmail: "info@neu.de", website: "https://neu.de" });
    // fremder Inhaber
    await as(f.a.admin.id);
    expect((await branding.PUT(req("/", { method: "PUT", json: { mainColor: "#000000" } }), slugParams(slug))).status).toBe(403);
  });

  it("nach Prüfung der Preise veröffentlichen; danach kein Branchenwechsel mehr, sobald Kunden existieren", async () => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { slug } });
    const ids = (await prisma.tenantService.findMany({ where: { tenantId: t.id }, select: { id: true } })).map((s) => s.id);
    expect((await services.PATCH(req("/", { method: "PATCH", json: { changes: ids.map((id) => ({ id, isExample: false })) } }), slugParams(slug))).status).toBe(200);
    const done = await json(await setup.POST(req("/", { method: "POST", json: { action: "complete", publish: true } }), slugParams(slug)));
    expect(done.body).toMatchObject({ completed: true, publicEnabled: true, canPublish: true });
    expect(await findPublicTenant(slug)).not.toBeNull();

    await prisma.customer.create({ data: { tenantId: t.id, firstName: "A", lastName: "B" } });
    expect((await setup.POST(req("/", { method: "POST", json: { action: "industry", industry: "beauty" } }), slugParams(slug))).status).toBe(409);
    expect((await json(await setup.GET(req("/"), slugParams(slug)))).body.canChangeIndustry).toBe(false);
  });
});
