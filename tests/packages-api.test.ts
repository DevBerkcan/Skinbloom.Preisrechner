/** Phase 1.5: Pakete pflegen – Validierung, Mandantentrennung, Vorlagen-Kopie. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ adminId: null as string | null }));
vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-auth")>()),
  getServerSession: vi.fn(async () => (session.adminId ? { adminId: session.adminId, user: {} } : null)),
}));

import prisma from "@/lib/prisma";
import * as services from "@/app/api/tenants/[slug]/services/route";
import * as tenants from "@/app/api/tenants/route";
import { Fixture, req, seed, slugParams } from "./helpers";

let f: Fixture;
let achseln: string, beine: string, mannBart: string;

async function createService(json: Record<string, unknown>, slug = "alpha") {
  return services.POST(req("/", { method: "POST", json: { gender: "Frau", serviceTypeId: f.a.type.id, ...json } }), slugParams(slug));
}

beforeAll(async () => {
  f = await seed();
  session.adminId = f.a.admin.id;
  achseln = (await (await createService({ name: "Achseln", priceSingle: 30 })).json()).id;
  beine = (await (await createService({ name: "Beine", priceSingle: 70 })).json()).id;
  mannBart = (await (await createService({ name: "Bart", priceSingle: 40, gender: "Mann" })).json()).id;
});
beforeEach(() => {
  session.adminId = f.a.admin.id;
});

describe("Paket anlegen", () => {
  it("speichert Paket mit Sitzungen und enthaltenen Leistungen", async () => {
    const res = await createService({ name: "Paket A+B", priceSingle: 90, isPackage: true, sessions: 3, itemIds: [achseln, beine] });
    expect(res.status).toBe(201);
    const p = await res.json();
    expect(p).toMatchObject({ isPackage: true, sessions: 3 });
    expect(p.packageItems.map((i: { serviceId: string }) => i.serviceId).sort()).toEqual([achseln, beine].sort());
  });

  // Lazy, weil die IDs erst nach beforeAll feststehen
  it.each<[string, () => Record<string, unknown>, string]>([
    ["ohne Inhalt", () => ({ itemIds: [] }), "mindestens eine"],
    ["fremdes Geschlecht", () => ({ itemIds: [mannBart] }), "selben Auswahl"],
    ["Leistung eines anderen Mandanten", () => ({ itemIds: [f.b.service.id] }), "nicht gefunden"],
    ["ungültige Sitzungen", () => ({ itemIds: [achseln], sessions: 0 }), "Sitzungen"],
  ])("lehnt ab: %s", async (_name, extra, message) => {
    const res = await createService({ name: "X", priceSingle: 10, isPackage: true, ...extra() });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain(message);
  });

  it("Pakete in Paketen sind nicht erlaubt", async () => {
    const inner = await (await createService({ name: "Inner", priceSingle: 10, isPackage: true, itemIds: [achseln] })).json();
    const res = await createService({ name: "Outer", priceSingle: 10, isPackage: true, itemIds: [inner.id] });
    expect(res.status).toBe(400);
  });
});

describe("Paket ändern", () => {
  it("Leistung, die in einem Paket steckt, kann kein Paket werden und nicht das Geschlecht wechseln", async () => {
    const asPackage = await services.PUT(req("/", { method: "PUT", json: { id: achseln, isPackage: true, itemIds: [beine] } }), slugParams("alpha"));
    expect(asPackage.status).toBe(400);
    const gender = await services.PUT(req("/", { method: "PUT", json: { id: achseln, gender: "Mann", priceSingle: 30 } }), slugParams("alpha"));
    expect(gender.status).toBe(400);
    expect((await prisma.tenantService.findUniqueOrThrow({ where: { id: achseln } })).gender).toBe("Frau");
  });

  it("Paket kann sich nicht selbst enthalten; Inhalt wird beim Speichern ersetzt", async () => {
    const p = await (await createService({ name: "P", priceSingle: 50, isPackage: true, itemIds: [achseln] })).json();
    const self = await services.PUT(req("/", { method: "PUT", json: { id: p.id, isPackage: true, itemIds: [p.id] } }), slugParams("alpha"));
    expect(self.status).toBe(400);
    const ok = await services.PUT(req("/", { method: "PUT", json: { id: p.id, priceSingle: 50, isPackage: true, sessions: 2, itemIds: [beine] } }), slugParams("alpha"));
    expect(ok.status).toBe(200);
    expect(await prisma.packageItem.findMany({ where: { packageId: p.id }, select: { serviceId: true } })).toEqual([{ serviceId: beine }]);
    // Paket wieder zur Einzelleistung → Inhalt wird entfernt
    await services.PUT(req("/", { method: "PUT", json: { id: p.id, priceSingle: 50, isPackage: false } }), slugParams("alpha"));
    expect(await prisma.packageItem.count({ where: { packageId: p.id } })).toBe(0);
  });

  it("PUT ohne Paket-Felder (alter Client) lässt Paket-Inhalt unverändert", async () => {
    const p = await (await createService({ name: "Q", priceSingle: 50, isPackage: true, itemIds: [achseln] })).json();
    await services.PUT(req("/", { method: "PUT", json: { id: p.id, name: "Q neu", priceSingle: 55 } }), slugParams("alpha"));
    const stored = await prisma.tenantService.findUniqueOrThrow({ where: { id: p.id }, include: { packageItems: true } });
    expect(stored).toMatchObject({ name: "Q neu", isPackage: true });
    expect(stored.packageItems).toHaveLength(1);
  });
});

describe("Mandantentrennung bei Paketen", () => {
  it("Admin B kann kein Paket mit Leistungen von A anlegen", async () => {
    session.adminId = f.b.admin.id;
    const res = await services.POST(
      req("/", { method: "POST", json: { gender: "Frau", serviceTypeId: f.b.type.id, name: "Fremd", priceSingle: 1, isPackage: true, itemIds: [achseln] } }),
      slugParams("beta")
    );
    expect(res.status).toBe(400);
    expect(await prisma.packageItem.count({ where: { serviceId: achseln, package: { tenantId: f.b.tenant.id } } })).toBe(0);
  });
});

describe("Vorlage kopieren", () => {
  it("übernimmt Pakete mit Verweisen auf die neuen Leistungen", async () => {
    session.adminId = f.superAdmin.id;
    const res = await tenants.POST(req("/", { method: "POST", json: { name: "Kopie", slug: "kopie", copyFromTenantId: f.a.tenant.id } }));
    expect(res.status).toBe(201);
    const copy = await prisma.tenant.findUniqueOrThrow({ where: { slug: "kopie" } });
    const pkgs = await prisma.tenantService.findMany({
      where: { tenantId: copy.id, isPackage: true },
      include: { packageItems: { include: { service: true } } },
    });
    const sourcePkgs = await prisma.tenantService.count({ where: { tenantId: f.a.tenant.id, isPackage: true } });
    expect(pkgs).toHaveLength(sourcePkgs);
    for (const p of pkgs) {
      expect(p.packageItems.length).toBeGreaterThan(0);
      // Alle Verweise zeigen auf Leistungen des neuen Mandanten
      for (const item of p.packageItems) expect(item.service.tenantId).toBe(copy.id);
    }
  });
});
