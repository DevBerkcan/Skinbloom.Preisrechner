/** Phase 1.9: Feinschliff – Rabatt, Plausibilität, Header, Preisliste (Sammelspeichern, CSV), statische Wächter. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "fs";
import path from "path";

const session = vi.hoisted(() => ({ adminId: null as string | null }));
vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-auth")>()),
  getServerSession: vi.fn(async () => (session.adminId ? { adminId: session.adminId, user: {} } : null)),
}));

import prisma from "@/lib/prisma";
import * as services from "@/app/api/tenants/[slug]/services/route";
import * as csvRoute from "@/app/api/tenants/[slug]/services/csv/route";
import * as customers from "@/app/api/customers/route";
import * as customer from "@/app/api/customers/[id]/route";
import { isValidDiscount, parseDiscountInput, sanitizeDiscountInput } from "@/lib/pricing";
import { plausibilityWarnings, type PriceRow } from "@/lib/plausibility";
import { parseCsv, parseCsvNumber, toCsv } from "@/lib/csv";
import { formatEuro } from "@/lib/format";
import nextConfig, { securityHeaders } from "../next.config";
import { Fixture, idParams, req, seed, slugParams } from "./helpers";

const SRC = path.resolve(__dirname, "../src");
function sourceFiles(dir = SRC): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? sourceFiles(p) : /\.(tsx?|css)$/.test(e.name) ? [p] : [];
  });
}

// ------------------------------------------------------------------ Rabatt

describe("Rabattfeld", () => {
  it.each([
    ["020", "20"],
    ["0", "0"],
    ["00", "0"],
    ["5.5", "5,5"],
    ["12,345", "12,34"],
    [",5", "0,5"],
    ["1a0", "10"],
    ["-5", "5"],
  ])("bereinigt %j zu %j", (raw, clean) => {
    expect(sanitizeDiscountInput(raw)).toBe(clean);
  });

  it("Grenzen 0 bis 100", () => {
    expect(parseDiscountInput("")).toBe(0);
    expect(parseDiscountInput("100")).toBe(100);
    expect(parseDiscountInput("100,5")).toBeNull();
    expect(parseDiscountInput("20,5")).toBe(20.5);
    expect(isValidDiscount(-1)).toBe(false);
    expect(isValidDiscount(Number.NaN)).toBe(false);
  });
});

describe("Rabatt serverseitig", () => {
  let f: Fixture;
  beforeAll(async () => {
    f = await seed();
  });
  beforeEach(() => {
    session.adminId = f.a.admin.id;
  });
  const create = (json: Record<string, unknown>) =>
    customers.POST(req("/", { method: "POST", json: { firstName: "E", lastName: "M", tenantSlug: "alpha", ...json } }));

  it.each([[101], [-1], ["20"], [true]])("POST lehnt %j ab", async (discountPercent) => {
    const res = await create({ discountPercent });
    expect(res.status).toBe(400);
  });

  it("POST und PUT akzeptieren 0 bis 100", async () => {
    const res = await create({ discountPercent: 20 });
    expect(res.status).toBe(201);
    const { id } = await res.json();
    const put = (discountPercent: unknown) =>
      customer.PUT(req("/", { method: "PUT", json: { discountPercent } }), idParams(id));
    expect((await put(100)).status).toBe(200);
    expect((await put(150)).status).toBe(400);
    expect((await prisma.customer.findUnique({ where: { id } }))?.discountPercent).toBe(100);
  });
});

// ------------------------------------------------------------ Plausibilität

const row = (r: Partial<PriceRow> & { id: string; name: string; priceSingle: number }): PriceRow => ({
  gender: "Frau",
  serviceTypeId: "laser",
  priceArea5: null,
  priceArea3: null,
  ...r,
});

describe("Plausibilitätsprüfung", () => {
  it("bekannter Fall ALANUR/LaserMe: Dekolleté 3er-Paket 449 € vs. 3 × 450 €", () => {
    // Wie im Bestand: nicht als Paket markiert, nur am Namen erkennbar
    const w = plausibilityWarnings([
      row({ id: "d", name: "Dekollete", priceSingle: 450 }),
      row({ id: "d3", name: "Dekollete · 3er Paket", priceSingle: 449 }),
    ]);
    expect(w).toHaveLength(1);
    expect(w[0].serviceId).toBe("d3");
    expect(w[0].message).toContain("Ungewöhnlich hoher Paketrabatt");
    expect(w[0].message).toContain("67 %");
  });

  it("normales 3er-Paket ohne Hinweis", () => {
    expect(
      plausibilityWarnings([
        row({ id: "g", name: "Gesicht", priceSingle: 399 }),
        row({ id: "g3", name: "Gesicht · 3er Paket", priceSingle: 1113 }),
      ])
    ).toEqual([]);
  });

  it("Paket teurer als Einzelkäufe", () => {
    const w = plausibilityWarnings([
      row({ id: "a", name: "A", priceSingle: 30 }),
      row({ id: "b", name: "B", priceSingle: 70 }),
      row({ id: "p", name: "A+B", priceSingle: 120, isPackage: true, sessions: 1, itemIds: ["a", "b"] }),
    ]);
    expect(w).toEqual([{ serviceId: "p", message: expect.stringContaining("teurer als die Einzelkäufe") }]);
    expect(w[0].message).toContain(formatEuro(100));
  });

  it("markiertes Paket mit Sitzungen: Vergleich gegen Summe × Sitzungen", () => {
    const rows = [
      row({ id: "a", name: "A", priceSingle: 100 }),
      row({ id: "p", name: "A 5x", priceSingle: 400, isPackage: true, sessions: 5, itemIds: ["a"] }),
    ];
    expect(plausibilityWarnings(rows)).toEqual([]);
    rows[1].priceSingle = 200; // 60 % Rabatt
    expect(plausibilityWarnings(rows)[0].message).toContain("60 %");
  });

  it("Staffel teurer als Einzelpreis bzw. ab 5 teurer als ab 3", () => {
    const w = plausibilityWarnings([
      row({ id: "x", name: "X", priceSingle: 100, priceArea3: 110, priceArea5: 120 }),
    ]);
    expect(w.map((x) => x.message)).toEqual([
      expect.stringContaining("ab 3 Arealen"),
      expect.stringContaining("ab 5 Arealen"),
      expect.stringContaining("höher als ab 3 Arealen"),
    ]);
    expect(plausibilityWarnings([row({ id: "y", name: "Y", priceSingle: 100, priceArea3: 90, priceArea5: 80 })])).toEqual([]);
  });

  it("Paket-Name wird nur innerhalb gleichen Geschlechts und gleicher Art verglichen", () => {
    expect(
      plausibilityWarnings([
        row({ id: "d", name: "Dekollete", priceSingle: 450, gender: "Mann" }),
        row({ id: "d3", name: "Dekollete · 3er Paket", priceSingle: 449 }),
      ])
    ).toEqual([]);
  });
});

// ------------------------------------------------------------------ Header

describe("Security-Header", () => {
  it("setzt CSP, nosniff, Referrer-, Permissions-Policy, frame-ancestors; kein X-Powered-By", async () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    const rules = await nextConfig.headers!();
    // Phase 3: alles außer /embed/ bekommt die vollen Header; /embed/ nur Grund-Header (CSP setzt die Middleware).
    expect(rules[0]).toEqual({ source: "/((?!embed/).*)", headers: securityHeaders });
    const embed = rules.find((r) => r.source === "/embed/:path*")!;
    expect(embed.headers.map((x) => x.key)).not.toContain("X-Frame-Options");
    expect(embed.headers.map((x) => x.key)).not.toContain("Content-Security-Policy");
    const full = new RegExp(`^${rules[0].source}$`);
    for (const path of ["/", "/alpha", "/p/alpha", "/a/x", "/embedx", "/api/embed/x"]) expect(full.test(path)).toBe(true);
    expect(full.test("/embed/alpha")).toBe(false);
    const h = Object.fromEntries(securityHeaders.map((x) => [x.key, x.value]));
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(h["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(h["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Permissions-Policy"]).toContain("camera=()");
  });
});

// ------------------------------------------------------------------ CSV

describe("CSV-Format", () => {
  it("BOM, Semikolon, Dezimalkomma, Anführungszeichen und Formel-Schutz", () => {
    const text = toCsv([["Name", "Preis"], ['Gesicht; "groß"', 12.5], ["=HYPERLINK(1)", null]]);
    expect(text.startsWith("\uFEFF")).toBe(true);
    expect(text).toContain('"Gesicht; ""groß""";12,5');
    expect(text).toContain("'=HYPERLINK(1);");
    expect(parseCsv(text)).toEqual([["Name", "Preis"], ['Gesicht; "groß"', "12,5"], ["=HYPERLINK(1)", ""]]);
  });

  it("liest auch Komma-getrennte Dateien und Zahlen in beiden Schreibweisen", () => {
    expect(parseCsv("a,b\n1,2\n")).toEqual([["a", "b"], ["1", "2"]]);
    expect(parseCsvNumber("1.250,00")).toBe(1250);
    expect(parseCsvNumber("12.5")).toBe(12.5);
    expect(parseCsvNumber("12,50 €")).toBe(12.5);
    expect(parseCsvNumber("")).toBeNull();
    expect(parseCsvNumber("abc")).toBeNaN();
  });
});

// ------------------------------------------------------ Preisliste (API)

describe("Preisliste: gesammeltes Speichern und CSV", () => {
  let f: Fixture;
  let s1: string, s2: string;

  const patch = (changes: unknown, slug = "alpha") =>
    services.PATCH(req("/", { method: "PATCH", json: { changes } }), slugParams(slug));
  const importCsv = (csv: string, apply = false, slug = "alpha") =>
    csvRoute.POST(req("/", { method: "POST", json: { csv, apply } }), slugParams(slug));
  const header = "ID;Geschlecht;Behandlungsart;Name;ab 5 Areale;ab 3 Areale;Einzelpreis;Reihenfolge;Aktiv";

  beforeAll(async () => {
    f = await seed();
    s1 = f.a.service.id;
    s2 = (
      await prisma.tenantService.create({
        data: { tenantId: f.a.tenant.id, serviceTypeId: f.a.type.id, gender: "Frau", name: "Zweite", priceSingle: 50, sortOrder: 2 },
      })
    ).id;
  });
  beforeEach(() => {
    session.adminId = f.a.admin.id;
  });

  it("speichert mehrere Änderungen auf einmal und liefert Hinweise", async () => {
    const res = await patch([
      { id: s1, priceSingle: 120, priceArea3: 130, sortOrder: 2 },
      { id: s2, name: "Zweite neu", sortOrder: 1 },
    ]);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.warnings).toEqual([{ serviceId: s1, message: expect.stringContaining("ab 3 Arealen") }]);
    const db = await prisma.tenantService.findMany({ where: { id: { in: [s1, s2] } }, orderBy: { sortOrder: "asc" } });
    expect(db.map((s) => [s.name, s.sortOrder])).toEqual([["Zweite neu", 1], ["Leistung alpha", 2]]);
    expect(db[1]).toMatchObject({ priceSingle: 120, priceArea3: 130 });
  });

  it("alles oder nichts: eine ungültige Änderung verwirft den ganzen Satz", async () => {
    const res = await patch([{ id: s1, priceSingle: 999 }, { id: s2, priceSingle: -5 }]);
    expect(res.status).toBe(400);
    expect((await prisma.tenantService.findUnique({ where: { id: s1 } }))?.priceSingle).toBe(120);
  });

  it.each<[string, () => unknown]>([
    ["leerer Name", () => [{ id: s1, name: " " }]],
    ["Preis als Text", () => [{ id: s1, priceSingle: "10" }]],
    ["Reihenfolge negativ", () => [{ id: s1, sortOrder: -1 }]],
    ["doppelte ID", () => [{ id: s1 }, { id: s1 }]],
    ["keine Liste", () => "x"],
  ])("lehnt ab: %s", async (_n, changes) => {
    expect((await patch(changes())).status).toBe(400);
  });

  it("Mandantentrennung: fremde Leistung → 404, fremder Mandant → 403/404", async () => {
    expect((await patch([{ id: f.b.service.id, priceSingle: 1 }])).status).toBe(404);
    expect((await patch([{ id: s1, priceSingle: 1 }], "beta")).status).toBeGreaterThanOrEqual(403);
    expect((await prisma.tenantService.findUnique({ where: { id: f.b.service.id } }))?.priceSingle).toBe(100);
    expect((await csvRoute.GET(req("/"), slugParams("beta"))).status).toBeGreaterThanOrEqual(403);
    expect((await importCsv(`${header}\n`, false, "beta")).status).toBeGreaterThanOrEqual(403);
  });

  it("Export enthält nur eigene Leistungen im Excel-Format", async () => {
    const res = await csvRoute.GET(req("/"), slugParams("alpha"));
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain("preisliste-alpha-");
    const text = await res.text();
    const rows = parseCsv(text);
    // Phase 4: die bisherigen 9 Spalten bleiben unverändert vorne, neue Spalten hängen hinten an
    expect(rows[0].slice(0, 9).join(";")).toBe(header);
    expect(rows[0].slice(9)).toEqual(["Preisart", "Einheit", "Menge min", "Menge max", "Schritt", "Zuschlag %", "Mindestpreis", "Intervall", "ab-Preis"]);
    expect(rows.slice(1).map((r) => r[3]).sort()).toEqual(["Leistung alpha", "Zweite neu"]);
    expect(text).not.toContain("Leistung beta");
    expect(text).toContain(";120;2;ja");
  });

  it("Rundreise: unveränderter Export → keine Änderungen", async () => {
    const text = await (await csvRoute.GET(req("/"), slugParams("alpha"))).text();
    const plan = await (await importCsv(text)).json();
    expect(plan).toMatchObject({ applied: false, updates: [], creates: [], errors: [], unchanged: 2 });
  });

  it("Vorschau speichert nichts, Übernehmen ändert und legt an – löscht nie", async () => {
    const csv = [
      header,
      `${s1};Frau;typ alpha;Leistung alpha;;;99,90;2;ja`,
      `;Frau;Typ alpha;Neu aus CSV;;;45;3;ja`,
    ].join("\r\n"); // s2 fehlt in der Datei → bleibt bestehen
    const preview = await (await importCsv(csv)).json();
    expect(preview.errors).toEqual([]);
    expect(preview.updates).toEqual([
      expect.objectContaining({ id: s1, changes: expect.arrayContaining([{ field: "priceSingle", from: 120, to: 99.9 }, { field: "priceArea3", from: 130, to: null }]) }),
    ]);
    expect(preview.creates).toEqual([expect.objectContaining({ name: "Neu aus CSV", priceSingle: 45 })]);
    expect((await prisma.tenantService.findUnique({ where: { id: s1 } }))?.priceSingle).toBe(120);

    const applied = await importCsv(csv, true);
    expect(applied.status).toBe(200);
    expect((await prisma.tenantService.findUnique({ where: { id: s1 } }))?.priceSingle).toBe(99.9);
    const names = (await prisma.tenantService.findMany({ where: { tenantId: f.a.tenant.id } })).map((s) => s.name).sort();
    expect(names).toEqual(["Leistung alpha", "Neu aus CSV", "Zweite neu"]);
  });

  it("Fehler blockieren das Übernehmen vollständig", async () => {
    const before = await prisma.tenantService.count();
    const csv = [
      header,
      `${s1};Frau;Typ alpha;Leistung alpha;;;1;2;ja`,
      `;Frau;Gibt es nicht;X;;;10;1;ja`,
      `${f.b.service.id};Frau;Typ alpha;Fremd;;;1;1;ja`,
      `;Divers;Typ alpha;Y;;;10;1;ja`,
      `;Frau;Typ alpha;Z;;;zehn;1;ja`,
    ].join("\n");
    const res = await importCsv(csv, true);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.errors.map((e: { line: number }) => e.line)).toEqual([3, 4, 5, 6]);
    expect(data.errors[0].message).toContain("Unbekannte Behandlungsart");
    expect(data.errors[1].message).toContain("gibt es bei diesem Mandanten nicht");
    expect(await prisma.tenantService.count()).toBe(before);
    expect((await prisma.tenantService.findUnique({ where: { id: s1 } }))?.priceSingle).toBe(99.9);
  });

  it("fehlende Pflichtspalte und Hinweise in der Vorschau", async () => {
    expect((await (await importCsv("Name;Preis\nA;1")).json()).errors[0].message).toContain("Spalte fehlt");
    const csv = [header, `;Frau;Typ alpha;Neu aus CSV · 3er Paket;;;10;9;ja`].join("\n");
    const plan = await (await importCsv(csv)).json();
    expect(plan.warnings).toEqual([expect.objectContaining({ message: expect.stringContaining("Paketrabatt") })]);
  });
});

// ------------------------------------------------------- statische Wächter

describe("Statische Wächter", () => {
  const files = sourceFiles();
  const read = (p: string) => fs.readFileSync(p, "utf-8");

  it("keine Beträge im Format 167.40€", () => {
    const hits = files.filter((p) => /toFixed\(2\)\s*\}?\s*€|toFixed\(2\)\}\s*€/.test(read(p)));
    expect(hits.map((p) => path.relative(SRC, p))).toEqual([]);
  });

  it("keine ASCII-Umlaute in Texten", () => {
    const pattern = /\b(Loeschen|loeschen|Zugaenge|aendern|Aendern|Hinzufuegen|hinzufuegen|Sekundaerfarbe|oeffnen|Aenderungen|waehlen)\b/;
    const hits = files.filter((p) => pattern.test(read(p)));
    expect(hits.map((p) => path.relative(SRC, p))).toEqual([]);
  });

  it("Kunden-Link in den Mandanten-Details zeigt auf /[slug]/admin/customers", () => {
    const page = read(path.join(SRC, "app/admin/tenants/[id]/page.tsx"));
    expect(page).not.toMatch(/href=["{]`?\/admin\/customers/);
    expect(page).toContain("/admin/customers`}");
  });

  it("eigene 404-Seite und Titel-Vorlage", () => {
    expect(read(path.join(SRC, "app/not-found.tsx"))).toContain("Seite nicht gefunden");
    expect(read(path.join(SRC, "app/layout.tsx"))).toContain('template: "%s – Gentle Calc"');
  });

  it("Checkbox in der Preistabelle löst die Zeile nicht doppelt aus", () => {
    const table = read(path.join(SRC, "components/PricingTable.tsx"));
    expect(table).toMatch(/type="checkbox"[\s\S]{0,400}stopPropagation/);
    expect(table).toContain("auswählen`}");
  });

  it("Dialoge sind bei geringer Höhe scrollbar", () => {
    expect(read(path.join(SRC, "components/ui/dialog.tsx"))).toContain("max-h-[calc(100dvh-2rem)] overflow-y-auto");
  });

  it("jedes <input>, <select> und <textarea> hat einen zugänglichen Namen", () => {
    const missing: string[] = [];
    for (const p of files.filter((f) => f.endsWith(".tsx"))) {
      const text = read(p);
      for (const m of text.matchAll(/<(input|select|textarea)\b/g)) {
        // Attribute bis zum schließenden ">" auf oberster Ebene ({…} kann "=>" enthalten)
        let depth = 0;
        let end = m.index! + m[0].length;
        for (; end < text.length; end++) {
          const ch = text[end];
          if (ch === "{") depth++;
          else if (ch === "}") depth--;
          else if (ch === ">" && depth === 0) break;
        }
        const attrs = text.slice(m.index! + m[0].length, end);
        if (/type="hidden"/.test(attrs) || /aria-label|aria-labelledby|\bid=/.test(attrs)) continue;
        // in ein <label> eingeschlossen?
        const before = text.slice(Math.max(0, m.index! - 600), m.index);
        const open = before.lastIndexOf("<label");
        const close = before.lastIndexOf("</label>");
        if (open > close) continue;
        missing.push(`${path.relative(SRC, p)}:${text.slice(0, m.index).split("\n").length}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
