/** Phase 4 (mit DB): Branchenvorlagen, Begriffe, Preisarten, Bedingungen und Mengen über die APIs. */
import { NextRequest } from "next/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ adminId: null as string | null }));
vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-auth")>()),
  getServerSession: vi.fn(async () => (session.adminId ? { adminId: session.adminId, user: {} } : null)),
}));
vi.mock("resend", () => ({ Resend: class { emails = { send: vi.fn(async () => ({ data: { id: "m" }, error: null })) }; } }));

import prisma from "@/lib/prisma";
import * as tenants from "@/app/api/tenants/route";
import * as services from "@/app/api/tenants/[slug]/services/route";
import * as csvRoute from "@/app/api/tenants/[slug]/services/csv/route";
import * as vocabulary from "@/app/api/tenants/[slug]/vocabulary/route";
import * as quoteRoute from "@/app/api/public/[slug]/quote/route";
import * as customers from "@/app/api/customers/route";
import { loadPublicCalculator } from "@/lib/publicPage";
import { templateById } from "@/lib/templates";
import { parseCsv } from "@/lib/csv";
import { Fixture, req, seed, slugParams } from "./helpers";

let f: Fixture;
let autoId: string;
let autoAdmin: string;
const ids: Record<string, string> = {};
const as = (id: string | null) => (session.adminId = id);
let ip = 0;
const quote = (slug: string, json: unknown) =>
  quoteRoute.POST(
    new NextRequest(`http://localhost/api/public/${slug}/quote`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `198.51.100.${++ip % 250}` },
      body: JSON.stringify(json),
    }),
    slugParams(slug)
  );

beforeAll(async () => {
  f = await seed();
  as(f.superAdmin.id);
  const res = await tenants.POST(req("/", { method: "POST", json: { name: "Auto", slug: "auto-test", industry: "auto" } }));
  expect(res.status).toBe(201);
  const t = await prisma.tenant.findUniqueOrThrow({ where: { slug: "auto-test" } });
  autoId = t.id;
  await prisma.tenant.update({ where: { id: autoId }, data: { publicEnabled: true, publicPriceMode: "immediate" } });
  const admin = await prisma.admin.create({ data: { username: "admin-auto", password: "x", tenantId: autoId } });
  autoAdmin = admin.id;
  for (const s of await prisma.tenantService.findMany({ where: { tenantId: autoId, gender: "Kleinwagen" } })) ids[s.name] = s.id;
});
beforeEach(() => as(autoAdmin));

describe("Mandant aus Branchenvorlage", () => {
  it("übernimmt Begriffe, Dimension und Beispiel-Leistungen samt Bedingungen", async () => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: autoId } });
    const tpl = templateById("auto")!;
    expect(t).toMatchObject({ industry: "auto", dimensionLabel: "Fahrzeugklasse", dimensionOptions: tpl.dimension!.options.map((o) => o.value) });
    const count = tpl.categories.flatMap((c) => c.services).length * tpl.dimension!.options.length;
    const all = await prisma.tenantService.findMany({ where: { tenantId: autoId } });
    expect(all).toHaveLength(count);
    expect(all.every((s) => s.isExample)).toBe(true);
    // Preisfaktor je Fahrzeugklasse
    const suv = all.find((s) => s.gender === "SUV und Van" && s.name === "Innenraumreinigung")!;
    expect(suv.priceSingle).toBe(Math.round(89 * 1.4));
    const conds = await prisma.serviceCondition.findMany({ where: { tenantId: autoId } });
    expect(conds).toHaveLength(3 * tpl.dimension!.options.length);
    expect(conds).toContainEqual(expect.objectContaining({ kind: "requires", serviceId: ids["Keramikversiegelung"], targetId: ids["Lackpolitur einstufig"] }));
    const km = all.find((s) => s.id === ids["Hol- und Bringservice"])!;
    expect(km).toMatchObject({ priceType: "quantity", unit: "km", quantityMin: 1, quantityMax: 200, minPrice: 25 });
  });

  it("ohne Beispiel-Leistungen, unbekannte Branche, nur Superadmin", async () => {
    as(f.superAdmin.id);
    expect((await tenants.POST(req("/", { method: "POST", json: { name: "Leer", slug: "leer-test", industry: "cleaning", exampleServices: false } }))).status).toBe(201);
    const leer = await prisma.tenant.findUniqueOrThrow({ where: { slug: "leer-test" }, include: { _count: { select: { services: true } } } });
    expect(leer._count.services).toBe(0);
    expect(leer.dimensionLabel).toBe("Objektart");
    expect((await tenants.POST(req("/", { method: "POST", json: { name: "X", slug: "x-test", industry: "raumfahrt" } }))).status).toBe(400);
    as(f.a.admin.id);
    expect((await tenants.POST(req("/", { method: "POST", json: { name: "Y", slug: "y-test", industry: "auto" } }))).status).toBeGreaterThanOrEqual(401);
    expect(await prisma.tenant.findUnique({ where: { slug: "y-test" } })).toBeNull();
  });

  it("ohne Branche: wie bisher (Beauty-Standard, keine Leistungen)", async () => {
    as(f.superAdmin.id);
    expect((await tenants.POST(req("/", { method: "POST", json: { name: "Alt", slug: "alt-test" } }))).status).toBe(201);
    const t = await prisma.tenant.findUniqueOrThrow({ where: { slug: "alt-test" }, include: { _count: { select: { services: true } } } });
    expect(t).toMatchObject({ industry: "beauty", dimensionLabel: "Geschlecht", dimensionOptions: ["Frau", "Mann"], tier3At: 3, tier5At: 5, terms: null });
    expect(t._count.services).toBe(0);
  });
});

describe("Öffentlicher Rechner mit Bedingungen und Mengen", () => {
  it("Katalog liefert Begriffe, Dimension, Bedingungen und Beispiel-Kennzeichen", async () => {
    const { props } = await loadPublicCalculator("auto-test");
    expect(props.tenant.vocabulary.dimension?.label).toBe("Fahrzeugklasse");
    expect(props.catalog.genders.map((g) => g.gender)).toEqual(templateById("auto")!.dimension!.options.map((o) => o.value));
    expect(props.catalog.conditions.length).toBeGreaterThan(0);
    const items = props.catalog.genders[0].categories.flatMap((c) => c.items);
    const km = items.find((i) => i.name === "Hol- und Bringservice")!;
    expect(km).toMatchObject({ priceType: "quantity", unit: "km", quantity: { min: 1, max: 200, step: 1 }, isExample: true });
    expect(JSON.stringify(props)).not.toContain(autoId);
  });

  it("Server erzwingt Bedingungen", async () => {
    const r1 = await quote("auto-test", { serviceIds: [ids["Keramikversiegelung"]], gender: "Kleinwagen" });
    expect(r1.status).toBe(400);
    expect((await r1.json()).error).toContain("Lackpolitur");
    const r2 = await quote("auto-test", { serviceIds: [ids["Vollfolierung"], ids["Dach folieren"]], gender: "Kleinwagen" });
    expect(r2.status).toBe(400);
    const r3 = await quote("auto-test", { serviceIds: [ids["Tierhaarentfernung"]], gender: "Kleinwagen" });
    expect(r3.status).toBe(400);
    const ok = await quote("auto-test", { serviceIds: [ids["Lackpolitur einstufig"], ids["Keramikversiegelung"]], gender: "Kleinwagen" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ mode: "immediate", totalCents: 24900 + 69000, priceFrom: true });
  });

  it("Mengen: Standard = Minimum (mit Mindestpreis), Raster und Grenzen, keine Menge für Festpreise", async () => {
    const km = ids["Hol- und Bringservice"];
    const def = await (await quote("auto-test", { serviceIds: [km], gender: "Kleinwagen" })).json();
    expect(def.totalCents).toBe(2500); // 1 km × 1,20 € → Mindestpreis 25 €
    const far = await (await quote("auto-test", { serviceIds: [km], gender: "Kleinwagen", quantities: { [km]: 50 } })).json();
    expect(far.totalCents).toBe(6000);
    expect(far.lines[0]).toMatchObject({ quantity: 50, unit: "km" });
    for (const bad of [0, 201, 1.5, -1, "5"]) {
      expect((await quote("auto-test", { serviceIds: [km], gender: "Kleinwagen", quantities: { [km]: bad } })).status, String(bad)).toBe(400);
    }
    expect((await quote("auto-test", { serviceIds: [ids["Ozonbehandlung"]], gender: "Kleinwagen", quantities: { [ids["Ozonbehandlung"]]: 2 } })).status).toBe(400);
    expect((await quote("auto-test", { serviceIds: [km], gender: "Kleinwagen", quantities: { [ids["Ozonbehandlung"]]: 2 } })).status).toBe(400);
  });

  it("Zuschlag in Prozent rechnet der Server auf die übrigen Leistungen", async () => {
    const res = await (await quote("auto-test", { serviceIds: [ids["Innenraumreinigung"], ids["Express-Zuschlag"]], gender: "Kleinwagen" })).json();
    expect(res.totalCents).toBe(8900 + 1780);
  });
});

describe("Angebot mit wiederkehrenden Leistungen", () => {
  it("speichert einmalige und monatliche Summe getrennt, Rabatt auf beide", async () => {
    as(f.superAdmin.id);
    await tenants.POST(req("/", { method: "POST", json: { name: "Rein", slug: "rein-test", industry: "cleaning" } }));
    const rein = await prisma.tenant.findUniqueOrThrow({ where: { slug: "rein-test" } });
    const admin = await prisma.admin.create({ data: { username: "admin-rein", password: "x", tenantId: rein.id } });
    as(admin.id);
    const [unterhalt, grund] = await Promise.all(
      ["Unterhaltsreinigung", "Grundreinigung"].map((name) => prisma.tenantService.findFirstOrThrow({ where: { tenantId: rein.id, gender: "Büro", name } }))
    );
    const res = await customers.POST(
      req("/", {
        method: "POST",
        json: { firstName: "A", lastName: "B", tenantSlug: "rein-test", gender: "Büro", serviceIds: [unterhalt.id, grund.id], quantities: { [unterhalt.id]: 200, [grund.id]: 100 }, discountPercent: 10 },
      })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    // Grundreinigung 100 m² × 4,90 € = 490 €, einmalig; Unterhalt 200 m² × 2,20 € = 440 € / Monat
    expect(body.offer).toMatchObject({ subtotalCents: 49000, discountCents: 4900, totalCents: 44100, priceFrom: true });
    expect(body.offer.recurring).toEqual([{ interval: "month", subtotalCents: 44000, discountCents: 4400, totalCents: 39600 }]);
    expect(body.gender).toBe("Büro");
  });
});

describe("Leistungen pflegen: Preisarten, Bedingungen, Beispielpreise", () => {
  const put = (json: Record<string, unknown>, slug = "auto-test") => services.PUT(req("/", { method: "PUT", json }), slugParams(slug));

  it("prüft Preisarten beim Speichern", async () => {
    const id = ids["Ozonbehandlung"];
    expect((await put({ id, priceType: "quantity" })).status).toBe(400);
    expect((await put({ id, priceType: "tiered", recurringInterval: "month" })).status).toBe(400);
    expect((await put({ id, isPackage: true, itemIds: [ids["Dach folieren"]] })).status).toBe(400); // Paket mit Festpreis
    const ok = await put({ id, priceType: "fixed", recurringInterval: "month" });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ recurringInterval: "month", isExample: true });
  });

  it("Bedingungen: speichern, Ausschluss in beide Richtungen ersetzen, fremde Dimension ablehnen", async () => {
    const a = ids["Scheibentönung hinten"];
    const other = await prisma.tenantService.findFirstOrThrow({ where: { tenantId: autoId, gender: "Transporter", name: "Dach folieren" } });
    expect((await put({ id: a, conditions: { requires: [other.id] } })).status).toBe(400);
    expect((await put({ id: a, conditions: { requires: [a] } })).status).toBe(400);
    expect((await put({ id: a, conditions: { requires: [f.a.service.id] } })).status).toBe(400); // fremder Mandant
    // Vollfolierung schließt Dach aus – vom Dach aus abwählen entfernt den Ausschluss
    expect((await put({ id: ids["Dach folieren"], conditions: { excludes: [] } })).status).toBe(200);
    expect(await prisma.serviceCondition.count({ where: { kind: "excludes", serviceId: ids["Vollfolierung"] } })).toBe(0);
    expect((await put({ id: ids["Dach folieren"], conditions: { excludes: [ids["Vollfolierung"]], showIf: [a] } })).status).toBe(200);
    expect((await quote("auto-test", { serviceIds: [ids["Vollfolierung"], a, ids["Dach folieren"]], gender: "Kleinwagen" })).status).toBe(400);
    // widersprüchlich: erfordert und schließt aus zugleich
    expect((await put({ id: ids["Dach folieren"], conditions: { requires: [ids["Vollfolierung"]], excludes: [ids["Vollfolierung"]] } })).status).toBe(400);
  });

  it("anderer Mandant kann nichts ändern", async () => {
    as(f.a.admin.id);
    expect((await put({ id: ids["Ozonbehandlung"], priceSingle: 1 })).status).toBeGreaterThanOrEqual(403);
    expect((await put({ id: ids["Ozonbehandlung"], priceSingle: 1 }, "alpha")).status).toBeGreaterThanOrEqual(400);
    expect((await prisma.tenantService.findUniqueOrThrow({ where: { id: ids["Ozonbehandlung"] } })).priceSingle).toBe(79);
  });

  it("Beispielpreis: bei Preisänderung oder Bestätigung erledigt, sonst bleibt er", async () => {
    const id = ids["Innenraumreinigung"];
    await put({ id, name: "Innenraumreinigung" });
    // Teil-Update ohne Staffelpreise lässt sie stehen und lässt den Beispielpreis offen
    expect(await prisma.tenantService.findUniqueOrThrow({ where: { id } })).toMatchObject({ isExample: true, priceArea3: 79, priceArea5: 69 });
    await put({ id, priceSingle: 95 });
    expect((await prisma.tenantService.findUniqueOrThrow({ where: { id } })).isExample).toBe(false);
    const patch = await services.PATCH(req("/", { method: "PATCH", json: { changes: [{ id: ids["Ozonbehandlung"], isExample: false }] } }), slugParams("auto-test"));
    expect(patch.status).toBe(200);
    expect((await prisma.tenantService.findUniqueOrThrow({ where: { id: ids["Ozonbehandlung"] } })).isExample).toBe(false);
    expect((await put({ id, isExample: true })).status).toBe(400);
  });
});

describe("CSV mit neuen Spalten", () => {
  it("Export → Import ohne Änderung; Einheit-Änderung wird erkannt", async () => {
    const res = await csvRoute.GET(req("/"), slugParams("auto-test"));
    const text = (await res.text()).replace(/^\uFEFF/, "");
    const rows = parseCsv(text);
    expect(rows[0].slice(0, 4)).toEqual(["ID", "Fahrzeugklasse", "Bereich", "Name"]);
    expect(rows[0]).toContain("Preisart");
    const post = (csv: string, apply = false) => csvRoute.POST(req("/", { method: "POST", json: { csv, apply } }), slugParams("auto-test"));
    const same = await (await post(text)).json();
    expect(same).toMatchObject({ updates: [], creates: [], errors: [] });
    const unitCol = rows[0].indexOf("Einheit");
    const kmRow = rows.findIndex((r) => r[0] === ids["Hol- und Bringservice"]);
    const changed = rows.map((r, i) => (i === kmRow ? r.map((c, j) => (j === unitCol ? "Meile" : c)) : r)).map((r) => r.join(";")).join("\n");
    const preview = await (await post(changed)).json();
    expect(preview.errors).toEqual([]);
    expect(preview.updates).toEqual([expect.objectContaining({ id: ids["Hol- und Bringservice"], changes: [{ field: "unit", from: "km", to: "Meile" }] })]);
    // Menge ohne Einheit ist ungültig
    const broken = rows.map((r, i) => (i === kmRow ? r.map((c, j) => (j === unitCol ? "" : c)) : r)).map((r) => r.join(";")).join("\n");
    expect((await (await post(broken)).json()).errors.length).toBeGreaterThan(0);
  });
});

describe("Begriffe und Dimension ändern", () => {
  const save = (json: unknown, slug = "auto-test") => vocabulary.PUT(req("/", { method: "PUT", json }), slugParams(slug));
  const current = async () => (await (await vocabulary.GET(req("/"), slugParams("auto-test"))).json()).vocabulary;

  it("nur eigener Mandant, Eingaben geprüft", async () => {
    as(f.a.admin.id);
    expect((await save({ terms: {}, dimension: null })).status).toBeGreaterThanOrEqual(403);
    as(autoAdmin);
    const v = await current();
    expect((await save({ ...v, tiers: { tier3At: 5, tier5At: 5 } })).status).toBe(400);
    expect((await save({ ...v, dimension: { label: "X", options: ["nur einer"] } })).status).toBe(400);
  });

  it("Wert entfernen mit Leistungen → 409; umbenennen zieht Leistungen nach", async () => {
    const v = await current();
    const options = v.dimension.options as string[];
    const without = { ...v, dimension: { ...v.dimension, options: options.filter((o) => o !== "Transporter") } };
    expect((await save(without)).status).toBe(409);
    const renamed = { ...v, dimension: { ...v.dimension, options: options.map((o) => (o === "Transporter" ? "Nutzfahrzeug" : o)) }, renames: { Transporter: "Nutzfahrzeug" } };
    expect((await save(renamed)).status).toBe(200);
    expect(await prisma.tenantService.count({ where: { tenantId: autoId, gender: "Transporter" } })).toBe(0);
    expect(await prisma.tenantService.count({ where: { tenantId: autoId, gender: "Nutzfahrzeug" } })).toBeGreaterThan(0);
  });

  it("Beauty-Mandant: Frau/Mann tauschen funktioniert, Angebote bleiben eingefroren", async () => {
    as(f.a.admin.id);
    const v = (await (await vocabulary.GET(req("/"), slugParams("alpha"))).json()).vocabulary;
    expect(v.dimension).toEqual({ label: "Geschlecht", options: ["Frau", "Mann"] });
    const before = await prisma.tenantService.count({ where: { tenantId: f.a.tenant.id, gender: "Frau" } });
    expect((await save({ ...v, renames: { Frau: "Mann", Mann: "Frau" } }, "alpha")).status).toBe(200);
    expect(await prisma.tenantService.count({ where: { tenantId: f.a.tenant.id, gender: "Mann" } })).toBe(before);
    expect((await save({ ...v, renames: { Frau: "Mann", Mann: "Frau" } }, "alpha")).status).toBe(200);
    expect(await prisma.tenantService.count({ where: { tenantId: f.a.tenant.id, gender: "Frau" } })).toBe(before);
  });

  it("Dimension ganz entfernen: Werte werden zu „ohne Auswahl“", async () => {
    as(f.superAdmin.id);
    await tenants.POST(req("/", { method: "POST", json: { name: "Mal", slug: "mal-test", industry: "cleaning" } }));
    const t = await prisma.tenant.findUniqueOrThrow({ where: { slug: "mal-test" } });
    await prisma.tenant.update({ where: { id: t.id }, data: { publicEnabled: true } });
    const admin = await prisma.admin.create({ data: { username: "admin-mal", password: "x", tenantId: t.id } });
    as(admin.id);
    const v = (await (await vocabulary.GET(req("/"), slugParams("mal-test"))).json()).vocabulary;
    expect(v.dimension.label).toBe("Objektart");
    const renames = Object.fromEntries((v.dimension.options as string[]).slice(0, 1).map((o) => [o, ""]));
    expect((await save({ ...v, dimension: null, renames }, "mal-test")).status).toBe(409); // weitere Werte haben noch Leistungen
    await prisma.tenantService.deleteMany({ where: { tenantId: t.id, gender: { notIn: Object.keys(renames) } } });
    expect((await save({ ...v, dimension: null, renames }, "mal-test")).status).toBe(200);
    expect(await prisma.tenantService.count({ where: { tenantId: t.id, gender: "" } })).toBeGreaterThan(0);
    const { props } = await loadPublicCalculator("mal-test");
    expect(props.tenant.vocabulary.dimension).toBeNull();
    expect(props.catalog.genders.map((g) => g.gender)).toEqual([""]);
    // Bedingungen blieben erhalten (gleicher Dimensionswert)
    expect(props.catalog.conditions.length).toBeGreaterThan(0);
  });
});
