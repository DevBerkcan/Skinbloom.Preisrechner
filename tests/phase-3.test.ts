/** Phase 3: öffentlicher Rechner, Anfragen (Leads), Angebotsannahme, Spam-Schutz, Rate-Limits, Webhook. */
import { createHmac } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ adminId: null as string | null }));
const sendMail = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({ data: { id: "mail-1" }, error: null as unknown })));
vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-auth")>()),
  getServerSession: vi.fn(async () => (session.adminId ? { adminId: session.adminId, user: {} } : null)),
}));
vi.mock("resend", () => ({ Resend: class { emails = { send: sendMail }; } }));
vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async (host: string) =>
    host.startsWith("internal.") ? [{ address: "10.0.0.5", family: 4 }] : [{ address: "93.184.216.34", family: 4 }]
  ),
}));

import prisma from "@/lib/prisma";
import * as quoteRoute from "@/app/api/public/[slug]/quote/route";
import * as leadsRoute from "@/app/api/public/[slug]/leads/route";
import * as acceptRoute from "@/app/api/public/offers/accept/route";
import * as tenantLeads from "@/app/api/tenants/[slug]/leads/route";
import * as leadRoute from "@/app/api/leads/[id]/route";
import * as leadOfferRoute from "@/app/api/leads/[id]/offer/route";
import * as settingsRoute from "@/app/api/tenants/[slug]/public-settings/route";
import * as webhookRoute from "@/app/api/tenants/[slug]/public-settings/webhook/route";
import * as sendEmail from "@/app/api/offers/send-email/route";
import * as customers from "@/app/api/customers/route";
import * as tenants from "@/app/api/tenants/route";
import PublicPage from "@/app/p/[slug]/page";
import AcceptPage from "@/app/a/[token]/page";
import { middleware } from "@/middleware";
import { frameAncestors, normalizeOrigin, parseOrigins } from "@/lib/embed";
import { parseLeadInput } from "@/lib/leads";
import { loadPublicCalculator } from "@/lib/publicPage";
import { priceRange, publicQuoteView } from "@/lib/publicCalc";
import { purgeExpiredLeads } from "@/lib/privacy";
import { calculateQuote, quoteServiceFromEuro } from "@/lib/quote";
import { hashKey, hit } from "@/lib/rateLimit";
import { checkFormToken, issueFormToken } from "@/lib/spam";
import { deliverWebhook, isPrivateAddress, signPayload, validateWebhookUrl } from "@/lib/webhook";
import { Fixture, idParams, navigationOutcome, req, seed, slugParams } from "./helpers";

let f: Fixture;
const ref: Record<string, string> = {};
let maleId: string;
const REFERENCE: [string, number, number, number][] = [
  ["Gesicht", 71, 60, 53],
  ["Kinn", 35, 30, 26],
  ["Nacken", 59, 50, 44],
  ["Hals", 47, 40, 37],
  ["Hände", 35, 30, 26],
];
const allRef = () => REFERENCE.map(([n]) => ref[n]);

let ipCounter = 0;
const freshIp = () => `203.0.113.${++ipCounter % 250}`;

function post(pathname: string, json: unknown, ip = freshIp()) {
  return new NextRequest(`http://localhost${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1` },
    body: JSON.stringify(json),
  });
}

const quote = (slug: string, json: unknown, ip?: string) => quoteRoute.POST(post(`/api/public/${slug}/quote`, json, ip), slugParams(slug));
const validToken = (slug = "alpha") => issueFormToken(slug, Date.now() - 5000);
const leadBody = (extra: Record<string, unknown> = {}) => ({
  formToken: validToken(),
  name: "Erika Muster",
  email: `erika${++ipCounter}@example.com`,
  phone: "0171 1234567",
  message: "Hallo",
  consent: true,
  gender: "Frau",
  serviceIds: allRef(),
  ...extra,
});
const submit = (json: unknown, slug = "alpha", ip?: string) => leadsRoute.POST(post(`/api/public/${slug}/leads`, json, ip), slugParams(slug));
const as = (admin: { id: string } | null) => (session.adminId = admin?.id ?? null);

const fetchMock = vi.fn(async (..._args: unknown[]) => new Response("ok", { status: 200 }));

beforeAll(async () => {
  f = await seed();
  const type = await prisma.tenantServiceType.create({ data: { tenantId: f.a.tenant.id, name: "Laser" } });
  for (const [name, single, t3, t5] of REFERENCE) {
    ref[name] = (
      await prisma.tenantService.create({
        data: { tenantId: f.a.tenant.id, serviceTypeId: type.id, gender: "Frau", name, priceSingle: single, priceArea3: t3, priceArea5: t5 },
      })
    ).id;
  }
  maleId = (
    await prisma.tenantService.create({ data: { tenantId: f.a.tenant.id, serviceTypeId: type.id, gender: "Mann", name: "Rücken", priceSingle: 90 } })
  ).id;
  await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { publicEnabled: true, contactEmail: "praxis@alpha.example", embedOrigins: ["https://www.alpha.de"] } });
  await prisma.tenant.update({ where: { id: f.c.tenant.id }, data: { publicEnabled: true } }); // inaktiv
});

beforeEach(async () => {
  sendMail.mockClear();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  as(null);
  await prisma.rateLimit.deleteMany();
  await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { publicPriceMode: "immediate", webhookUrl: null, webhookSecret: null } });
});
afterEach(() => vi.unstubAllGlobals());

// ------------------------------------------------------------------ Bausteine

describe("Bausteine", () => {
  it("Spanne: ±10 %, auf 10 € nach außen gerundet", () => {
    expect(priceRange(18600)).toEqual({ lowCents: 16000, highCents: 21000 });
    expect(priceRange(0)).toEqual({ lowCents: 0, highCents: 0 });
    expect(priceRange(500)).toEqual({ lowCents: 0, highCents: 1000 });
    const r = priceRange(16740);
    expect(r.lowCents).toBeLessThanOrEqual(16740);
    expect(r.highCents).toBeGreaterThanOrEqual(16740);
  });

  it("Sicht je Modus: Spanne und 'nach Kontakt' verraten keine Einzelpreise", () => {
    const q = calculateQuote(REFERENCE.map(([n, s, t3, t5]) => quoteServiceFromEuro({ id: n, name: n, category: "L", priceSingle: s, priceArea3: t3, priceArea5: t5 })));
    expect(publicQuoteView(q, "immediate")).toMatchObject({ mode: "immediate", totalCents: 18600, singleTotalCents: 24700 });
    expect(publicQuoteView(q, "range")).toEqual({ mode: "range", count: 5, lowCents: 16000, highCents: 21000, recurring: [] });
    expect(publicQuoteView(q, "afterContact")).toEqual({ mode: "afterContact", count: 5 });
    expect(publicQuoteView(q, "afterContact", true)).toMatchObject({ mode: "immediate", totalCents: 18600 });
    expect(publicQuoteView(q, "range", true).mode).toBe("range");
  });

  it("Domains für die Einbettung", () => {
    expect(normalizeOrigin("www.example.de")).toBe("https://www.example.de");
    expect(normalizeOrigin("https://www.example.de/pfad?x=1")).toBe("https://www.example.de");
    expect(normalizeOrigin("https://*.example.de")).toBe("https://*.example.de");
    expect(normalizeOrigin("http://localhost:3000")).toBe("http://localhost:3000");
    for (const bad of ["http://example.de", "javascript:alert(1)", "https://*.de", "https://user:pw@example.de", "https://a.de; script-src *", "'self'", "*", "https://exa mple.de"]) {
      expect(normalizeOrigin(bad), bad).toBeNull();
    }
    expect(parseOrigins("a.de\nhttps://b.de, a.de")).toEqual({ ok: true, origins: ["https://a.de", "https://b.de"] });
    expect(parseOrigins(["https://a.de", "nope nope"]).ok).toBe(false);
    expect(parseOrigins(Array.from({ length: 11 }, (_, i) => `s${i}.de`)).ok).toBe(false);
    expect(frameAncestors([])).toBe("'none'");
    expect(frameAncestors(["https://a.de", "https://x.de; script-src *"])).toBe("https://a.de");
  });

  it("Webhook-URL: nur https, keine internen Ziele", () => {
    expect(validateWebhookUrl("https://hooks.example.com/x")).toEqual({ ok: true, url: "https://hooks.example.com/x" });
    expect(validateWebhookUrl("")).toEqual({ ok: true, url: null });
    for (const bad of [
      "http://hooks.example.com",
      "https://localhost/x",
      "https://127.0.0.1/x",
      "https://10.1.2.3/x",
      "https://169.254.169.254/latest",
      "https://[::1]/x",
      "https://user:pw@hooks.example.com",
      "https://db.internal/x",
      "ftp://x.de",
      "kein url",
    ]) {
      expect(validateWebhookUrl(bad).ok, bad).toBe(false);
    }
    for (const ip of ["10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.1", "127.0.0.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1"]) {
      expect(isPrivateAddress(ip), ip).toBe(true);
    }
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("Formular-Token: gültig, zu schnell, abgelaufen, manipuliert, anderer Mandant", () => {
    const now = Date.now();
    expect(checkFormToken("alpha", issueFormToken("alpha", now - 5000), now)).toBe("ok");
    expect(checkFormToken("alpha", issueFormToken("alpha", now - 1000), now)).toBe("too-fast");
    expect(checkFormToken("alpha", issueFormToken("alpha", now - 25 * 3600 * 1000), now)).toBe("expired");
    expect(checkFormToken("beta", issueFormToken("alpha", now - 5000), now)).toBe("invalid");
    const [ts, mac] = issueFormToken("alpha", now - 5000).split(".");
    expect(checkFormToken("alpha", `${Number(ts) - 100000}.${mac}`, now)).toBe("invalid");
    expect(checkFormToken("alpha", undefined, now)).toBe("invalid");
    expect(checkFormToken("alpha", "abc", now)).toBe("invalid");
  });

  it("Eingabeprüfung der Anfrage", () => {
    const base = { name: "Erika", email: "e@example.com", consent: true };
    expect(parseLeadInput(base).ok).toBe(true);
    expect(parseLeadInput({ ...base, consent: undefined }).ok).toBe(false);
    expect(parseLeadInput({ ...base, email: "kein" }).ok).toBe(false);
    expect(parseLeadInput({ ...base, name: "E" }).ok).toBe(false);
    expect(parseLeadInput({ ...base, name: "http://spam.example" }).ok).toBe(false);
    expect(parseLeadInput({ ...base, message: "a http://x b www.y c https://z" }).ok).toBe(false);
    expect(parseLeadInput({ ...base, phone: "abc" }).ok).toBe(false);
    const now = new Date("2026-12-24T10:00:00Z");
    expect(parseLeadInput({ ...base, kind: "appointment" }, now).ok).toBe(false);
    expect(parseLeadInput({ ...base, kind: "appointment", preferredDate: "2026-12-23" }, now).ok).toBe(false);
    expect(parseLeadInput({ ...base, kind: "appointment", preferredDate: "2028-01-01" }, now).ok).toBe(false);
    expect(parseLeadInput({ ...base, kind: "appointment", preferredDate: "2026-12-24", preferredTime: "nachts" }, now).ok).toBe(false);
    const ok = parseLeadInput({ ...base, kind: "appointment", preferredDate: "2026-12-28", preferredTime: "morning", message: " x\u0000y " }, now);
    expect(ok.ok && ok.value).toMatchObject({ kind: "appointment", preferredTime: "morning", message: "xy" });
  });

  it("Rate-Limit: zählt im Fenster, setzt danach zurück, speichert keine Klartext-IP", async () => {
    const t0 = new Date("2026-12-24T10:00:00Z");
    expect((await hit("t", "1.2.3.4", 2, 60, t0)).ok).toBe(true);
    expect((await hit("t", "1.2.3.4", 2, 60, new Date(t0.getTime() + 1000))).ok).toBe(true);
    const third = await hit("t", "1.2.3.4", 2, 60, new Date(t0.getTime() + 2000));
    expect(third).toMatchObject({ ok: false, count: 3 });
    expect(third.retryAfterSec).toBe(58);
    expect((await hit("t", "1.2.3.4", 2, 60, new Date(t0.getTime() + 61000))).ok).toBe(true);
    const keys = (await prisma.rateLimit.findMany()).map((r) => r.key).join(" ");
    expect(keys).not.toContain("1.2.3.4");
  });
});

// ------------------------------------------------------------------ Öffentliche Preisberechnung

describe("Öffentliche Preisberechnung", () => {
  it("Referenzfall ohne Rabatt – ein Rabatt vom Client wird ignoriert", async () => {
    const res = await quote("alpha", { serviceIds: allRef(), gender: "Frau", discountPercent: 50 });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ mode: "immediate", count: 5, singleTotalCents: 24700, totalCents: 18600 });
    expect(body.lines.map((l: { unitCents: number }) => l.unitCents)).toEqual([5300, 2600, 4400, 3700, 2600]);
    expect(JSON.stringify(body)).not.toMatch(/discount|tier|category/i);
  });

  it("Spanne und 'nach Kontakt' liefern keine Einzelpreise", async () => {
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { publicPriceMode: "range" } });
    expect(await (await quote("alpha", { serviceIds: allRef(), gender: "Frau" })).json()).toEqual({ mode: "range", count: 5, lowCents: 16000, highCents: 21000, recurring: [] });
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { publicPriceMode: "afterContact" } });
    expect(await (await quote("alpha", { serviceIds: allRef(), gender: "Frau" })).json()).toEqual({ mode: "afterContact", count: 5 });
  });

  it("abgelehnt: falsches Geschlecht, fremde, unbekannte Leistung, ungültige Eingabe", async () => {
    expect((await quote("alpha", { serviceIds: [maleId], gender: "Frau" })).status).toBe(400);
    expect((await quote("alpha", { serviceIds: [f.b.service.id], gender: "Frau" })).status).toBe(400);
    expect((await quote("alpha", { serviceIds: ["gibt-es-nicht"], gender: "Frau" })).status).toBe(400);
    expect((await quote("alpha", { serviceIds: "x", gender: "Frau" })).status).toBe(400);
    expect((await quote("alpha", { serviceIds: [] })).status).toBe(400);
    expect((await quote("alpha", { serviceIds: [maleId], gender: "Mann" })).status).toBe(200);
  });

  it("nicht freigeschaltete, inaktive und unbekannte Mandanten: 404", async () => {
    expect((await quote("beta", { serviceIds: [], gender: "Frau" })).status).toBe(404);
    expect((await quote("gamma", { serviceIds: [], gender: "Frau" })).status).toBe(404);
    expect((await quote("gibtsnicht", { serviceIds: [], gender: "Frau" })).status).toBe(404);
  });

  it("Rate-Limit je IP mit Retry-After", async () => {
    const ip = "198.51.100.7";
    await prisma.rateLimit.create({ data: { key: `quote:${hashKey("quote", ip)}`, count: 120, windowStart: new Date() } });
    const res = await quote("alpha", { serviceIds: allRef(), gender: "Frau" }, ip);
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await quote("alpha", { serviceIds: allRef(), gender: "Frau" }, "198.51.100.8")).status).toBe(200);
  });

  it("zu großer Body: 413", async () => {
    expect((await quote("alpha", { serviceIds: allRef(), gender: "Frau", pad: "x".repeat(30_000) })).status).toBe(413);
  });
});

// ------------------------------------------------------------------ Öffentliche Seite

describe("Öffentliche Seite /p/[slug]", () => {
  it("nur für aktive, freigeschaltete Mandanten", async () => {
    expect(await navigationOutcome(() => PublicPage({ params: Promise.resolve({ slug: "alpha" }) }))).toBeNull();
    expect(await navigationOutcome(() => PublicPage({ params: Promise.resolve({ slug: "beta" }) }))).toBe("404");
    expect(await navigationOutcome(() => PublicPage({ params: Promise.resolve({ slug: "gamma" }) }))).toBe("404");
  });

  it("ausgelieferte Daten: Positivliste, keine internen Daten", async () => {
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { webhookUrl: "https://hooks.example.com/x", webhookSecret: "whsec_geheim" } });
    await prisma.customer.update({ where: { id: f.a.customer.id }, data: { email: "kunde@alpha.example" } });
    const { props } = await loadPublicCalculator("alpha");
    expect(Object.keys(props.tenant).sort()).toEqual(["hasPrivacyNotice", "logoUrl", "mainColor", "name", "priceMode", "secondaryColor", "slug", "vocabulary"]);
    const json = JSON.stringify(props);
    for (const secret of ["whsec_geheim", "hooks.example.com", "praxis@alpha.example", "kunde@alpha.example", f.a.tenant.id, "priceArea", "discount", "Rabatt", "admin"]) {
      expect(json, secret).not.toContain(secret);
    }
    // Staffelpreise (ab 3 / ab 5) stehen nie im Katalog, Einzelpreise nur im Modus "immediate".
    const items = props.catalog.genders.flatMap((g) => g.categories.flatMap((c) => c.items));
    for (const item of items) expect(Object.keys(item).sort()).toEqual(["id", "isPackage", "name", "singleCents"]);
    const catalogJson = JSON.stringify(props.catalog);
    for (const tier of [6000, 5300, 3000, 2600]) expect(catalogJson).not.toContain(`:${tier}`);
    expect(catalogJson).toContain('"singleCents":7100');
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { publicPriceMode: "range" } });
    expect(JSON.stringify((await loadPublicCalculator("alpha")).props)).not.toContain("singleCents");
  });
});

// ------------------------------------------------------------------ Anfragen

describe("Anfragen aus dem öffentlichen Rechner", () => {
  it("legt Anfrage + eingefrorenes Angebot an, Mails an Betrieb und Interessent", async () => {
    const res = await submit(leadBody({ kind: "appointment", preferredDate: "2099-01-01", discountPercent: 50, totalCents: 1 }));
    // Datum zu weit in der Zukunft → abgelehnt; dann gültig
    expect(res.status).toBe(400);
    const tomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const ok = await submit(leadBody({ kind: "appointment", preferredDate: tomorrow, preferredTime: "morning", discountPercent: 50, totalCents: 1 }));
    expect(ok.status).toBe(201);
    const body = await ok.json();
    expect(body.quote).toMatchObject({ mode: "immediate", totalCents: 18600 });

    const lead = await prisma.lead.findFirstOrThrow({ where: { tenantId: f.a.tenant.id }, orderBy: { createdAt: "desc" }, include: { offers: true } });
    expect(lead).toMatchObject({ status: "new", kind: "appointment", preferredTime: "morning", source: "page", gender: "Frau", consentVersion: "lead-2026-12" });
    expect(lead.offers).toHaveLength(1);
    const offer = lead.offers[0];
    expect(offer).toMatchObject({ totalCents: 18600, discountBp: 0, singleTotalCents: 24700, customerId: null });
    const days = (offer.validUntil!.getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(29);
    expect(days).toBeLessThan(31.5);

    expect(sendMail).toHaveBeenCalledTimes(2);
    const [toBusiness, toLead] = sendMail.mock.calls.map((c) => c[0] as { to: string; replyTo?: string; html: string; subject: string });
    expect(toBusiness).toMatchObject({ to: "praxis@alpha.example", replyTo: lead.email });
    expect(toBusiness.html).toContain(`/alpha/admin/leads?lead=${lead.id}`);
    expect(toLead).toMatchObject({ to: lead.email, replyTo: "praxis@alpha.example" });
    expect(toLead.html).toContain("186,00");
    expect(toLead.html).toContain("Wunschtermin");
    expect(await prisma.auditLog.count({ where: { action: "lead.create", tenantId: f.a.tenant.id } })).toBeGreaterThan(0);
  });

  it("'nach Kontakt': Preis erst in der Antwort; Spanne: Mail ohne Einzelpreise", async () => {
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { publicPriceMode: "afterContact" } });
    expect((await (await submit(leadBody())).json()).quote).toMatchObject({ mode: "immediate", totalCents: 18600 });
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { publicPriceMode: "range" } });
    sendMail.mockClear();
    expect((await (await submit(leadBody())).json()).quote).toEqual({ mode: "range", count: 5, lowCents: 16000, highCents: 21000, recurring: [] });
    const toLead = sendMail.mock.calls[1][0] as { html: string };
    expect(toLead.html).toContain("ca. 160,00");
    expect(toLead.html).not.toContain("53,00");
  });

  it("Spam: Honeypot und zu schnelles Absenden → scheinbar ok, aber nichts gespeichert", async () => {
    const before = await prisma.lead.count();
    expect((await submit(leadBody({ website: "http://spam" }))).status).toBe(201);
    expect((await submit(leadBody({ formToken: issueFormToken("alpha", Date.now()) }))).status).toBe(201);
    expect(await prisma.lead.count()).toBe(before);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("abgelehnt: ungültiges/fremdes/abgelaufenes Token, fehlende Einwilligung, fremde Leistung", async () => {
    const before = await prisma.lead.count();
    expect((await submit(leadBody({ formToken: "x.y" }))).status).toBe(400);
    expect((await submit(leadBody({ formToken: validToken("beta") }))).status).toBe(400);
    expect((await submit(leadBody({ formToken: issueFormToken("alpha", Date.now() - 25 * 3600e3) }))).status).toBe(400);
    expect((await submit(leadBody({ consent: false }))).status).toBe(400);
    expect((await submit(leadBody({ serviceIds: [f.b.service.id] }))).status).toBe(400);
    expect((await submit(leadBody({ serviceIds: [maleId] }))).status).toBe(400);
    expect((await submit(leadBody(), "beta")).status).toBe(404);
    expect(await prisma.lead.count()).toBe(before);
  });

  it("Anfrage ohne Auswahl: Anfrage ja, Angebot nein", async () => {
    const res = await submit(leadBody({ serviceIds: [] }));
    expect(res.status).toBe(201);
    expect((await res.json()).quote).toBeNull();
    const lead = await prisma.lead.findFirstOrThrow({ orderBy: { createdAt: "desc" }, include: { offers: true } });
    expect(lead.offers).toHaveLength(0);
  });

  it("Rate-Limits: je IP (5 / 15 min) und je E-Mail-Adresse (3 / Tag)", async () => {
    const ip = "192.0.2.50";
    for (let i = 0; i < 5; i++) expect((await submit(leadBody(), "alpha", ip)).status).toBe(201);
    const blocked = await submit(leadBody(), "alpha", ip);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();

    const email = "viel@example.com";
    for (let i = 0; i < 3; i++) expect((await submit(leadBody({ email }))).status).toBe(201);
    expect((await submit(leadBody({ email: "VIEL@example.com" }))).status).toBe(429);
  });

  it("HTML in Eingaben wird in Mails escaped; Mail-Ausfall verhindert die Anfrage nicht", async () => {
    sendMail.mockResolvedValueOnce({ data: null as never, error: { message: "down" } });
    const res = await submit(leadBody({ name: "<img src=x onerror=alert(1)>", message: "<script>x</script>" }));
    expect(res.status).toBe(201);
    for (const call of sendMail.mock.calls) {
      const html = (call[0] as { html: string }).html;
      expect(html).not.toContain("<img src=x");
      expect(html).not.toContain("<script>");
    }
  });

  it("Webhook: signiert, ohne Weiterleitungen; interne Ziele werden nicht angefragt", async () => {
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { webhookUrl: "https://hooks.example.com/in", webhookSecret: "whsec_test" } });
    expect((await submit(leadBody())).status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit & { headers: Record<string, string> }];
    expect(String(url)).toBe("https://hooks.example.com/in");
    expect(init.redirect).toBe("manual");
    const ts = init.headers["x-gentlecalc-timestamp"];
    expect(init.headers["x-gentlecalc-signature"]).toBe(`sha256=${createHmac("sha256", "whsec_test").update(`${ts}.${init.body}`).digest("hex")}`);
    const payload = JSON.parse(String(init.body));
    expect(payload).toMatchObject({ event: "lead.created", tenant: { slug: "alpha" }, data: { lead: { status: "new" }, offer: { totalCents: 18600 } } });
    expect(await prisma.webhookDelivery.count({ where: { tenantId: f.a.tenant.id, ok: true, event: "lead.created" } })).toBe(1);

    // DNS zeigt auf internes Netz → kein Abruf, Fehler protokolliert, Anfrage trotzdem gespeichert
    fetchMock.mockClear();
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { webhookUrl: "https://internal.example.com/in" } });
    expect((await submit(leadBody())).status).toBe(201);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await prisma.webhookDelivery.findFirst({ where: { ok: false }, orderBy: { createdAt: "desc" } })).toMatchObject({ error: "Ziel ist eine interne Adresse" });
  });

  it("Webhook-Fehler (Zeitüberschreitung, HTTP 500) werden protokolliert und nicht geworfen", async () => {
    const tenant = { id: f.a.tenant.id, slug: "alpha", webhookUrl: "https://hooks.example.com/x", webhookSecret: "s" };
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 500 }));
    expect(await deliverWebhook(tenant, "ping", {})).toMatchObject({ ok: false, statusCode: 500 });
    fetchMock.mockRejectedValueOnce(new Error("timeout"));
    expect(await deliverWebhook(tenant, "ping", {})).toMatchObject({ ok: false, error: "timeout" });
    expect(await deliverWebhook({ ...tenant, webhookUrl: null }, "ping", {})).toBeNull();
    expect(signPayload("s", "1", "b")).toBe(`sha256=${createHmac("sha256", "s").update("1.b").digest("hex")}`);
  });
});

// ------------------------------------------------------------------ Verwaltung

describe("Anfragen verwalten", () => {
  let leadId: string;
  beforeAll(async () => {
    const res = await submit(leadBody({ name: "Verwaltung Test" }));
    expect(res.status).toBe(201);
    leadId = (await prisma.lead.findFirstOrThrow({ where: { name: "Verwaltung Test" } })).id;
  });

  it("Liste nur für eigenen Mandanten bzw. Superadmin, mit Statuszählern", async () => {
    expect((await tenantLeads.GET(req("/api/tenants/alpha/leads"), slugParams("alpha"))).status).toBe(401);
    as(f.b.admin);
    expect((await tenantLeads.GET(req("/api/tenants/alpha/leads"), slugParams("alpha"))).status).toBe(403);
    as(f.a.admin);
    const body = await (await tenantLeads.GET(req("/api/tenants/alpha/leads"), slugParams("alpha"))).json();
    expect(body.leads.length).toBeGreaterThan(0);
    expect(body.counts.new).toBe(body.leads.length);
    expect(body.leads[0].offers[0]).toHaveProperty("validUntil");
    expect((await tenantLeads.GET(req("/api/tenants/alpha/leads?status=won"), slugParams("alpha"))).status).toBe(200);
    expect((await tenantLeads.GET(req("/api/tenants/alpha/leads?status=quatsch"), slugParams("alpha"))).status).toBe(400);
    as(f.superAdmin);
    expect((await tenantLeads.GET(req("/api/tenants/alpha/leads"), slugParams("alpha"))).status).toBe(200);
  });

  it("Status ändern: protokolliert, Webhook lead.status_changed; fremde Admins abgewiesen", async () => {
    const patch = (json: unknown) => leadRoute.PATCH(req(`/api/leads/${leadId}`, { method: "PATCH", json }), idParams(leadId));
    expect((await patch({ status: "won" })).status).toBe(401);
    as(f.b.admin);
    expect((await patch({ status: "won" })).status).toBe(403);
    expect((await leadRoute.DELETE(req("/"), idParams(leadId))).status).toBe(403);
    expect(await prisma.lead.findUnique({ where: { id: leadId } })).not.toBeNull();

    as(f.a.admin);
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { webhookUrl: "https://hooks.example.com/in", webhookSecret: "s" } });
    expect((await patch({ status: "verkauft" })).status).toBe(400);
    const res = await patch({ status: "contacted", internalNote: "  angerufen  ", name: "Hacker" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "contacted", internalNote: "angerufen", name: "Verwaltung Test" });
    const payload = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(payload).toMatchObject({ event: "lead.status_changed", data: { previousStatus: "new", lead: { status: "contacted" } } });
    expect(await prisma.auditLog.findFirst({ where: { action: "lead.update" }, orderBy: { createdAt: "desc" } })).toMatchObject({
      adminId: f.a.admin.id,
      details: expect.objectContaining({ from: "new", to: "contacted" }),
    });
  });

  it("neues Angebot mit aktuellen Preisen; das alte bleibt unverändert", async () => {
    as(f.a.admin);
    await prisma.tenantService.update({ where: { id: ref["Gesicht"] }, data: { priceArea5: 63 } });
    const res = await leadOfferRoute.POST(req("/", { method: "POST", json: {} }), idParams(leadId));
    expect(res.status).toBe(201);
    expect((await res.json()).totalCents).toBe(19600);
    const offers = await prisma.offer.findMany({ where: { leadId }, orderBy: { createdAt: "asc" } });
    expect(offers.map((o) => o.totalCents)).toEqual([18600, 19600]);
    await prisma.tenantService.update({ where: { id: ref["Gesicht"] }, data: { priceArea5: 53 } });
    as(f.b.admin);
    expect((await leadOfferRoute.POST(req("/", { method: "POST", json: {} }), idParams(leadId))).status).toBe(403);
  });

  it("löschen entfernt Anfrage samt Angeboten (DSGVO)", async () => {
    as(f.a.admin);
    const res = await submit(leadBody({ name: "Zu Löschen" }));
    expect(res.status).toBe(201);
    const id = (await prisma.lead.findFirstOrThrow({ where: { name: "Zu Löschen" } })).id;
    expect((await leadRoute.DELETE(req("/"), idParams(id))).status).toBe(200);
    expect(await prisma.lead.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.offer.count({ where: { leadId: id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "lead.delete" } })).toBe(1);
  });

  it("Löschfrist gilt auch für Anfragen", async () => {
    const old = await prisma.lead.create({
      data: { tenantId: f.b.tenant.id, name: "Alt", email: "alt@example.com", consentAt: new Date() },
    });
    await prisma.$executeRaw`UPDATE "Lead" SET "updatedAt" = NOW() - INTERVAL '8 months' WHERE id = ${old.id}`;
    await prisma.tenant.update({ where: { id: f.b.tenant.id }, data: { retentionMonths: 6 } });
    expect(await purgeExpiredLeads({ tenantId: f.b.tenant.id })).toEqual({ [f.b.tenant.id]: 1 });
    expect(await prisma.lead.findUnique({ where: { id: old.id } })).toBeNull();
    await prisma.tenant.update({ where: { id: f.b.tenant.id }, data: { retentionMonths: null } });
  });
});

// ------------------------------------------------------------------ Versand und Annahme

describe("Angebot versenden und per Link annehmen", () => {
  let offerId: string;
  const send = (id: string) => {
    const fd = new FormData();
    fd.set("offerId", id);
    fd.set("tenantSlug", "alpha");
    fd.set("pdf", new Blob(["%PDF-1.4"], { type: "application/pdf" }), "a.pdf");
    return sendEmail.POST(req("/api/offers/send-email", { method: "POST", form: fd }));
  };
  const lastToken = () => {
    const html = (sendMail.mock.calls.at(-1)![0] as { html: string }).html;
    return html.match(/\/a\/([A-Za-z0-9_-]{43})/)![1];
  };
  const accept = (token: unknown, ip?: string) => acceptRoute.POST(post("/api/public/offers/accept", { token }, ip));

  beforeAll(async () => {
    await prisma.rateLimit.deleteMany();
    expect((await submit(leadBody({ name: "Annahme Test", email: "annahme@example.com" }))).status).toBe(201);
    offerId = (await prisma.offer.findFirstOrThrow({ where: { lead: { name: "Annahme Test" } } })).id;
  });

  it("Versand an die Adresse der Anfrage, mit Gültigkeit und Annahme-Link", async () => {
    as(f.a.admin);
    const res = await send(offerId);
    expect(res.status).toBe(200);
    const mail = sendMail.mock.calls.at(-1)![0] as { to: string; html: string; attachments: unknown[] };
    expect(mail.to).toBe("annahme@example.com");
    expect(mail.html).toContain("gültig bis");
    expect(mail.html).toContain("186,00");
    expect(mail.attachments).toHaveLength(1);
    const offer = await prisma.offer.findUniqueOrThrow({ where: { id: offerId } });
    expect(offer.sentAt).not.toBeNull();
    expect(offer.acceptTokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(mail.html).not.toContain(offer.acceptTokenHash!);
  });

  it("erneuter Versand macht den alten Link ungültig", async () => {
    as(f.a.admin);
    await send(offerId);
    const oldToken = lastToken();
    await send(offerId);
    const newToken = lastToken();
    expect(newToken).not.toBe(oldToken);
    expect((await accept(oldToken)).status).toBe(404);
  });

  it("Annahmeseite: unbekannter Link 404, gültiger Link zeigt das Angebot", async () => {
    as(f.a.admin);
    await send(offerId);
    const token = lastToken();
    expect(await navigationOutcome(() => AcceptPage({ params: Promise.resolve({ token: "x".repeat(43) }) }))).toBe("404");
    expect(await navigationOutcome(() => AcceptPage({ params: Promise.resolve({ token: "kurz" }) }))).toBe("404");
    expect(await navigationOutcome(() => AcceptPage({ params: Promise.resolve({ token }) }))).toBeNull();
  });

  it("annehmen: einmalig, Mail an den Betrieb, Webhook offer.accepted, protokolliert", async () => {
    as(f.a.admin);
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { webhookUrl: "https://hooks.example.com/in", webhookSecret: "s" } });
    await send(offerId);
    const token = lastToken();
    sendMail.mockClear();
    as(null);
    const res = await accept(token);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "accepted" });
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: offerId } })).acceptedAt).not.toBeNull();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0]).toMatchObject({ to: "praxis@alpha.example" });
    const payload = JSON.parse(String((fetchMock.mock.calls.at(-1)![1] as RequestInit).body));
    expect(payload).toMatchObject({ event: "offer.accepted", data: { offerId, totalCents: 18600 } });
    expect(await prisma.auditLog.count({ where: { action: "offer.accepted" } })).toBe(1);

    expect(await (await accept(token)).json()).toMatchObject({ status: "already" });
    expect(await prisma.auditLog.count({ where: { action: "offer.accepted" } })).toBe(1);
    as(f.a.admin);
    expect((await send(offerId)).status).toBe(409); // angenommen → kein erneuter Versand
  });

  it("abgelaufen: kein Versand, keine Annahme", async () => {
    as(f.a.admin);
    expect((await submit(leadBody({ name: "Abgelaufen" }))).status).toBe(201);
    const id = (await prisma.offer.findFirstOrThrow({ where: { lead: { name: "Abgelaufen" } } })).id;
    await send(id);
    const token = lastToken();
    await prisma.offer.update({ where: { id }, data: { validUntil: new Date(Date.now() - 1000) } });
    expect((await accept(token)).status).toBe(410);
    expect((await prisma.offer.findUniqueOrThrow({ where: { id } })).acceptedAt).toBeNull();
    expect((await send(id)).status).toBe(409);
  });

  it("ungültige Links und Rate-Limit", async () => {
    expect((await accept("x")).status).toBe(404);
    expect((await accept(undefined)).status).toBe(404);
    expect((await accept("A".repeat(43))).status).toBe(404);
    const ip = "192.0.2.99";
    for (let i = 0; i < 20; i++) await accept("A".repeat(43), ip);
    expect((await accept("A".repeat(43), ip)).status).toBe(429);
  });

  it("fremder Admin kann das Angebot nicht versenden", async () => {
    as(f.b.admin);
    expect((await send(offerId)).status).toBe(403);
  });

  it("Beratungsangebote bekommen ebenfalls ein Gültigkeitsdatum", async () => {
    as(f.a.admin);
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { offerValidityDays: 14 } });
    const res = await customers.POST(req("/", { method: "POST", json: { firstName: "B", lastName: "C", tenantSlug: "alpha", serviceIds: allRef(), discountPercent: 10 } }));
    expect(res.status).toBe(201);
    const { offer } = await res.json();
    const days = (new Date(offer.validUntil).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(13);
    expect(days).toBeLessThan(15.5);
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { offerValidityDays: 30 } });
  });
});

// ------------------------------------------------------------------ Einstellungen und Einbettung

describe("Einstellungen des Online-Rechners", () => {
  const put = (json: unknown, slug = "alpha") => settingsRoute.PUT(req(`/api/tenants/${slug}/public-settings`, { method: "PUT", json }), slugParams(slug));

  it("nur eigener Mandant bzw. Superadmin", async () => {
    expect((await put({ publicEnabled: true })).status).toBe(401);
    as(f.b.admin);
    expect((await put({ publicEnabled: false })).status).toBe(403);
    expect((await settingsRoute.GET(req("/"), slugParams("alpha"))).status).toBe(403);
    expect((await webhookRoute.POST(req("/", { method: "POST", json: { action: "rotate" } }), slugParams("alpha"))).status).toBe(403);
  });

  it("prüft Eingaben", async () => {
    as(f.a.admin);
    expect((await put({ publicPriceMode: "gratis" })).status).toBe(400);
    expect((await put({ offerValidityDays: 0 })).status).toBe(400);
    expect((await put({ offerValidityDays: 366 })).status).toBe(400);
    expect((await put({ offerValidityDays: 1.5 })).status).toBe(400);
    expect((await put({ embedOrigins: "https://a.de; script-src *" })).status).toBe(400);
    expect((await put({ webhookUrl: "http://hooks.example.com" })).status).toBe(400);
    expect((await put({ webhookUrl: "https://169.254.169.254/" })).status).toBe(400);
    expect((await put({ publicEnabled: "ja" })).status).toBe(400);
  });

  it("speichert; Geheimnis entsteht beim ersten Einrichten, bleibt beim URL-Wechsel, lässt sich erneuern", async () => {
    as(f.a.admin);
    const first = await (await put({ webhookUrl: "https://hooks.example.com/a", embedOrigins: "www.alpha.de\nhttps://*.alpha.de", publicPriceMode: "range", offerValidityDays: 21 })).json();
    expect(first).toMatchObject({ webhookUrl: "https://hooks.example.com/a", embedOrigins: ["https://www.alpha.de", "https://*.alpha.de"], publicPriceMode: "range", offerValidityDays: 21 });
    expect(first.webhookSecret).toMatch(/^whsec_[0-9a-f]{48}$/);
    const second = await (await put({ webhookUrl: "https://hooks.example.com/b" })).json();
    expect(second.webhookSecret).toBe(first.webhookSecret);
    const rotated = await (await webhookRoute.POST(req("/", { method: "POST", json: { action: "rotate" } }), slugParams("alpha"))).json();
    expect(rotated.webhookSecret).not.toBe(first.webhookSecret);
    const test = await (await webhookRoute.POST(req("/", { method: "POST", json: { action: "test" } }), slugParams("alpha"))).json();
    expect(test).toMatchObject({ ok: true, statusCode: 200 });
    const got = await (await settingsRoute.GET(req("/"), slugParams("alpha"))).json();
    expect(got.deliveries[0]).toMatchObject({ event: "ping", ok: true });
    expect(await (await put({ webhookUrl: "" })).json()).toMatchObject({ webhookUrl: null });
    await put({ embedOrigins: ["https://www.alpha.de"], offerValidityDays: 30 });
  });

  it("Widget: frame-ancestors je Mandant, sonst 'none'", async () => {
    const csp = async (slug: string) => (await middleware(new NextRequest(`http://localhost/embed/${slug}`))).headers.get("content-security-policy")!;
    expect(await csp("alpha")).toMatch(/frame-ancestors https:\/\/www\.alpha\.de(;|$)/);
    expect(await csp("beta")).toContain("frame-ancestors 'none'");
    expect(await csp("gamma")).toContain("frame-ancestors 'none'");
    expect(await csp("..%2Fadmin")).toContain("frame-ancestors 'none'");
    // Auch ein direkt in die DB geschriebener, kaputter Eintrag gelangt nicht in den Header.
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { embedOrigins: ["https://x.de; script-src *"] } });
    expect(await csp("alpha")).toContain("frame-ancestors 'none'");
    await prisma.tenant.update({ where: { id: f.a.tenant.id }, data: { embedOrigins: ["https://www.alpha.de"] } });
  });

  it("neue Pfade sind als Mandanten-Slug reserviert", async () => {
    as(f.superAdmin);
    for (const slug of ["p", "a", "embed"]) {
      const res = await tenants.POST(req("/", { method: "POST", json: { slug, name: slug } }));
      expect(res.status, slug).toBe(400);
    }
  });
});

// ------------------------------------------------------------------ Keine Server-Interna im Browser-Code

describe("Client-Komponenten", () => {
  const root = path.resolve(__dirname, "..", "src");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(n) ? [p] : [];
    });
  const resolve = (spec: string) => {
    const base = path.join(root, spec.replace(/^@\//, ""));
    return [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find((p) => {
      try {
        return statSync(p).isFile();
      } catch {
        return false;
      }
    });
  };
  /** Laufzeit-Importe (keine "import type") */
  const runtimeImports = (src: string) =>
    [...src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm), ...src.matchAll(/^export\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm)].map((m) => m[1]);
  const serverOnly = /^(node:|@prisma\/client$|@\/lib\/prisma$|resend$|bcrypt$|next-auth$)/;

  it("importieren weder Prisma noch Node-Module noch Geheimnisse (auch nicht indirekt)", () => {
    const offenders: string[] = [];
    for (const file of files(root)) {
      const src = readFileSync(file, "utf8");
      if (!/^["']use client["']/.test(src.trimStart())) continue;
      const seen = new Set<string>();
      const walk = (f: string, chain: string[]) => {
        if (seen.has(f)) return;
        seen.add(f);
        for (const spec of runtimeImports(readFileSync(f, "utf8"))) {
          if (serverOnly.test(spec)) offenders.push([...chain, spec].map((p) => path.relative(root, p)).join(" → "));
          else if (spec.startsWith("@/")) {
            const r = resolve(spec);
            if (r && !/^["']use client["']/.test(readFileSync(r, "utf8").trimStart())) walk(r, [...chain, r]);
          }
        }
      };
      walk(file, [file]);
    }
    expect(offenders).toEqual([]);
  });
});
