/** Phase 2: Server rechnet vor Speichern und Versenden neu; Angebote sind eingefroren. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ adminId: null as string | null }));
const sendMail = vi.hoisted(() => vi.fn(async () => ({ data: { id: "mail-1" }, error: null })));
vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-auth")>()),
  getServerSession: vi.fn(async () => (session.adminId ? { adminId: session.adminId, user: {} } : null)),
}));
vi.mock("resend", () => ({ Resend: class { emails = { send: sendMail }; } }));

import prisma from "@/lib/prisma";
import * as customers from "@/app/api/customers/route";
import * as customer from "@/app/api/customers/[id]/route";
import * as exportRoute from "@/app/api/customers/[id]/export/route";
import * as sendEmail from "@/app/api/offers/send-email/route";
import { Fixture, idParams, req, seed } from "./helpers";

let f: Fixture;
const ref: Record<string, string> = {};
let pkgId: string, inactiveId: string;

/** Referenzpreise (Einzel / ab 3 / ab 5) – siehe tests/quote.test.ts */
const REFERENCE: [string, number, number, number][] = [
  ["Gesicht", 71, 60, 53],
  ["Kinn", 35, 30, 26],
  ["Nacken", 59, 50, 44],
  ["Hals", 47, 40, 37],
  ["Hände", 35, 30, 26],
];

const create = (json: Record<string, unknown>) =>
  customers.POST(req("/", { method: "POST", json: { firstName: "Erika", lastName: "Muster", email: "erika@example.com", tenantSlug: "alpha", ...json } }));

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  fd.set("pdf", new Blob(["%PDF-1.4"], { type: "application/pdf" }), "a.pdf");
  return fd;
}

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
  pkgId = (
    await prisma.tenantService.create({
      data: { tenantId: f.a.tenant.id, serviceTypeId: type.id, gender: "Frau", name: "Paket", priceSingle: 99, isPackage: true },
    })
  ).id;
  inactiveId = (
    await prisma.tenantService.create({
      data: { tenantId: f.a.tenant.id, serviceTypeId: type.id, gender: "Frau", name: "Alt", priceSingle: 10, isActive: false },
    })
  ).id;
});
beforeEach(() => {
  session.adminId = f.a.admin.id;
  sendMail.mockClear();
});

describe("Server rechnet beim Speichern", () => {
  it("Referenzfall: 167,40 € aus Auswahl und Rabatt – Client-Beträge werden ignoriert", async () => {
    const res = await create({ serviceIds: Object.values(ref), discountPercent: 10, totalPrice: 1, selectedAreas: [{ name: "x", price: 1 }] });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.offer).toMatchObject({ singleTotalCents: 24_700, subtotalCents: 18_600, discountBp: 1000, discountCents: 1_860, totalCents: 16_740 });
    expect(body.offer.lines.map((l: { name: string }) => l.name)).toEqual(Object.keys(ref));
    expect(body.offer.rules).toMatchObject({ version: 1, tierScope: "all", tier5Fallback: "single" });
    expect(body).toMatchObject({ totalPrice: 167.4, discountPercent: 10 });
    expect(body.selectedAreas).toEqual([
      { name: "Gesicht", price: 53 },
      { name: "Kinn", price: 26 },
      { name: "Nacken", price: 44 },
      { name: "Hals", price: 37 },
      { name: "Hände", price: 26 },
    ]);
    const stored = await prisma.offer.findUniqueOrThrow({ where: { id: body.offer.id } });
    expect(stored).toMatchObject({ tenantId: f.a.tenant.id, customerId: body.id, totalCents: 16_740, createdById: f.a.admin.id });
  });

  it("Pakete zählen nicht für die Staffel", async () => {
    const body = await (await create({ serviceIds: [ref.Gesicht, ref.Kinn, pkgId] })).json();
    expect(body.offer.subtotalCents).toBe(7100 + 3500 + 9900);
  });

  it("Preise ohne Auswahl werden abgelehnt", async () => {
    const res = await create({ totalPrice: 10, selectedAreas: [{ name: "Gesicht", price: 10 }] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("Preise berechnet der Server");
  });

  it("doppelte Auswahl wird mit klarer Meldung abgelehnt", async () => {
    const res = await create({ serviceIds: [ref.Kinn, ref.Kinn] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("doppelt");
  });

  it("Kunde ohne Auswahl: kein Angebot, kein Preis", async () => {
    const body = await (await create({ serviceIds: [] })).json();
    expect(body.offer).toBeNull();
    expect(body.totalPrice).toBeNull();
  });

  it.each<[string, () => Record<string, unknown>]>([
    ["Leistung eines anderen Mandanten", () => ({ serviceIds: [f.b.service.id] })],
    ["inaktive Leistung", () => ({ serviceIds: [inactiveId] })],
    ["doppelte Leistung", () => ({ serviceIds: [ref.Kinn, ref.Kinn] })],
    ["unbekannte ID", () => ({ serviceIds: ["gibt-es-nicht"] })],
    ["keine Liste", () => ({ serviceIds: "x" })],
    ["Rabatt über 100", () => ({ serviceIds: [ref.Kinn], discountPercent: 150 })],
  ])("lehnt ab: %s – legt nichts an", async (_n, body) => {
    const before = [await prisma.customer.count(), await prisma.offer.count()];
    expect((await create(body())).status).toBe(400);
    expect([await prisma.customer.count(), await prisma.offer.count()]).toEqual(before);
  });
});

describe("eingefrorene Angebote", () => {
  it("Preis-, Namens- und Regeländerungen ändern alte Angebote nicht", async () => {
    const body = await (await create({ serviceIds: [ref.Gesicht, ref.Kinn, ref.Nacken], discountPercent: 5 })).json();
    const before = await prisma.offer.findUniqueOrThrow({ where: { id: body.offer.id } });
    expect(before.subtotalCents).toBe(6000 + 3000 + 5000);

    await prisma.tenantService.update({ where: { id: ref.Gesicht }, data: { priceSingle: 999, priceArea3: 999, name: "Gesicht NEU" } });
    await prisma.tenantService.update({ where: { id: ref.Kinn }, data: { isActive: false } });

    const after = await prisma.offer.findUniqueOrThrow({ where: { id: body.offer.id } });
    expect(after).toEqual(before);
    expect((after.lines as { name: string }[])[0].name).toBe("Gesicht");
    const cust = await prisma.customer.findUniqueOrThrow({ where: { id: body.id } });
    expect(cust.totalPrice).toBe(133); // 140 − 5 %

    // Löschen der Leistung lässt das Angebot ebenfalls unberührt
    await prisma.tenantService.delete({ where: { id: ref.Nacken } });
    expect(await prisma.offer.findUniqueOrThrow({ where: { id: body.offer.id } })).toEqual(before);

    // Neue Auswahl per PUT → neues Angebot mit aktuellen Preisen, das alte bleibt
    const res = await customer.PUT(req("/", { method: "PUT", json: { serviceIds: [ref.Gesicht], discountPercent: 0 } }), idParams(body.id));
    const updated = await res.json();
    expect(updated.offer.totalCents).toBe(99_900);
    expect(updated.offer.lines[0].name).toBe("Gesicht NEU");
    expect(await prisma.offer.findUniqueOrThrow({ where: { id: body.offer.id } })).toEqual(before);
    expect(await prisma.offer.count({ where: { customerId: body.id } })).toBe(2);

    // Wiederherstellen für die folgenden Tests
    await prisma.tenantService.update({ where: { id: ref.Gesicht }, data: { priceSingle: 71, priceArea3: 60, name: "Gesicht" } });
    await prisma.tenantService.update({ where: { id: ref.Kinn }, data: { isActive: true } });
  });

  it("PUT übernimmt keine Preise vom Client", async () => {
    const { id } = await (await create({ serviceIds: [ref.Kinn] })).json();
    const res = await customer.PUT(req("/", { method: "PUT", json: { totalPrice: 1 } }), idParams(id));
    expect(res.status).toBe(400);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id } })).totalPrice).toBe(35);
  });

  it("Auskunft (Export) enthält die Angebote; Löschen des Kunden löscht sie mit", async () => {
    const body = await (await create({ serviceIds: [ref.Kinn] })).json();
    const data = await (await exportRoute.GET(req("/"), idParams(body.id))).json();
    expect(data.offers).toEqual([expect.objectContaining({ totalCents: 3500 })]);
    await customer.DELETE(req("/", { method: "DELETE" }), idParams(body.id));
    expect(await prisma.offer.count({ where: { id: body.offer.id } })).toBe(0);
  });
});

describe("Versand nur gespeicherter Angebote", () => {
  it("geht an die hinterlegte Adresse mit dem Server-Betrag und wird protokolliert", async () => {
    const body = await (await create({ serviceIds: Object.keys(ref).filter((k) => k !== "Nacken").map((k) => ref[k]), discountPercent: 10 })).json();
    const res = await sendEmail.POST(req("/", { method: "POST", form: form({ offerId: body.offer.id, tenantSlug: "alpha", email: "angreifer@example.com" }) }));
    expect(res.status).toBe(200);
    const mail = (sendMail.mock.calls[0] as unknown as [{ to: string; html: string }])[0];
    expect(mail.to).toBe("erika@example.com");
    expect(mail.html).toContain(body.offer.totalCents === 0 ? "0,00" : new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(body.offer.totalCents / 100));
    expect((await prisma.offer.findUniqueOrThrow({ where: { id: body.offer.id } })).sentAt).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { action: "offer.sent", customerId: body.id } })).toBe(1);
  });

  it("ohne Angebot, fremdes Angebot oder Kunde ohne E-Mail → keine Mail", async () => {
    const foreign = await prisma.offer.create({
      data: { tenantId: f.b.tenant.id, customerId: f.b.customer.id, rules: {}, lines: [], singleTotalCents: 1, subtotalCents: 1, discountBp: 0, discountCents: 0, totalCents: 1 },
    });
    const noMail = await (await create({ serviceIds: [ref.Kinn], email: "" })).json();
    expect((await sendEmail.POST(req("/", { method: "POST", form: form({ tenantSlug: "alpha" }) }))).status).toBe(400);
    expect((await sendEmail.POST(req("/", { method: "POST", form: form({ tenantSlug: "alpha", offerId: foreign.id }) }))).status).toBe(404);
    expect((await sendEmail.POST(req("/", { method: "POST", form: form({ tenantSlug: "alpha", offerId: noMail.offer.id }) }))).status).toBe(400);
    expect(sendMail).not.toHaveBeenCalled();
  });
});
