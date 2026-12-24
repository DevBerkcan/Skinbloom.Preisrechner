/** Phase 1.7: Finanzierung je Mandant – Standard aus, nur vollständig konfiguriert sichtbar. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ adminId: null as string | null }));
vi.mock("next-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-auth")>()),
  getServerSession: vi.fn(async () => (session.adminId ? { adminId: session.adminId, user: {} } : null)),
}));

import prisma from "@/lib/prisma";
import * as financingApi from "@/app/api/tenants/[slug]/financing/route";
import * as tenantApi from "@/app/api/tenants/[slug]/route";
import {
  FinancingConfig,
  FinancingRow,
  activeFinancing,
  financingOffer,
  financingProblems,
  impliedEffectiveRateBp,
  monthlyRateCents,
  parseDecimalToHundredths,
} from "@/lib/financing";
import { FinancingCalculator } from "@/components/Footer";
import { Fixture, req, seed, slugParams } from "./helpers";

const COMPLETE: FinancingRow = {
  enabled: true,
  provider: "Testbank",
  url: "https://example.com/antrag",
  minAmountCents: 500_00,
  termsMonths: [24, 6, 12],
  nominalRateBp: 990,
  effectiveRateBp: 1036,
  legalText: "Pflichtangaben laut Anbieter.",
};

const norm = (s: string) => s.replace(/\u00a0/g, " ");

describe("Rechnung", () => {
  it("Annuität mit Sollzins (Vergleichswerte unabhängig berechnet)", () => {
    expect(monthlyRateCents(100_000, 12, 990)).toBe(8787);
    expect(monthlyRateCents(100_000, 24, 990)).toBe(4610);
    expect(monthlyRateCents(250_000, 6, 990)).toBe(42878);
  });

  it("0 % Sollzins: Betrag geteilt durch Monate", () => {
    expect(monthlyRateCents(6400, 24, 0)).toBe(267);
  });

  it("Effektivzins aus Sollzins (monatliche Verzinsung)", () => {
    expect(impliedEffectiveRateBp(990)).toBe(1036);
    expect(impliedEffectiveRateBp(0)).toBe(0);
  });

  it("Beispiele sortiert, Gesamtbetrag = Rate × Laufzeit", () => {
    const offer = financingOffer(1000, activeFinancing(COMPLETE)!);
    expect(offer).toEqual({
      kind: "examples",
      amountCents: 100_000,
      examples: [
        { months: 6, monthlyCents: monthlyRateCents(100_000, 6, 990), totalCents: monthlyRateCents(100_000, 6, 990) * 6 },
        { months: 12, monthlyCents: 8787, totalCents: 8787 * 12 },
        { months: 24, monthlyCents: 4610, totalCents: 4610 * 24 },
      ],
    });
  });

  it("unter Mindestbetrag keine Raten, bei 0 € gar nichts", () => {
    const config = activeFinancing(COMPLETE)!;
    expect(financingOffer(499.99, config)).toEqual({ kind: "below-minimum", minAmountCents: 500_00 });
    expect(financingOffer(500, config)?.kind).toBe("examples");
    expect(financingOffer(0, config)).toBeNull();
  });

  it("Eingaben im deutschen Format", () => {
    expect(parseDecimalToHundredths("9,90")).toBe(990);
    expect(parseDecimalToHundredths("9.9")).toBe(990);
    expect(parseDecimalToHundredths("1.250,50")).toBe(125_050);
    expect(parseDecimalToHundredths("500 €")).toBe(50_000);
    expect(parseDecimalToHundredths("")).toBeNull();
    expect(parseDecimalToHundredths("abc")).toBeNull();
  });
});

describe("Vollständigkeit", () => {
  it("vollständig und eingeschaltet → aktiv", () => {
    expect(financingProblems(COMPLETE)).toEqual([]);
    expect(activeFinancing(COMPLETE)?.termsMonths).toEqual([6, 12, 24]);
  });

  it("ausgeschaltet → nichts", () => {
    expect(activeFinancing({ ...COMPLETE, enabled: false })).toBeNull();
    expect(activeFinancing(null)).toBeNull();
  });

  it.each<[string, Partial<FinancingRow>]>([
    ["Anbieter", { provider: " " }],
    ["Link", { url: "http://example.com" }],
    ["Link", { url: "javascript:alert(1)" }],
    ["Mindestbetrag", { minAmountCents: null }],
    ["Laufzeiten", { termsMonths: [] }],
    ["Laufzeiten", { termsMonths: [0] }],
    ["Laufzeiten", { termsMonths: [12, 12] }],
    ["Sollzins", { nominalRateBp: null }],
    ["Effektiver Jahreszins", { effectiveRateBp: null }],
    ["Effektiver Jahreszins kann nicht unter", { effectiveRateBp: 990 }],
    ["Pflichttext", { legalText: "" }],
  ])("fehlt/ungültig: %s → keine Raten", (problem, patch) => {
    const row = { ...COMPLETE, ...patch };
    expect(financingProblems(row).join(" ")).toContain(problem);
    expect(activeFinancing(row)).toBeNull();
  });
});

describe("Anzeige im Rechner", () => {
  const render = (total: number, financing: FinancingConfig | null) =>
    norm(renderToStaticMarkup(<FinancingCalculator total={total} financing={financing} />));

  it("ohne Konfiguration nichts – kein Button, kein Anbieter", () => {
    expect(render(1000, null)).toBe("");
  });

  it("mit Konfiguration: Anbieter und Antrags-Link des Mandanten", () => {
    const html = render(1000, activeFinancing(COMPLETE));
    expect(html).toContain("Finanzierung über Testbank");
    expect(html).toContain('href="https://example.com/antrag"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("Jetzt finanzieren");
  });

  it("unter Mindestbetrag nur Hinweis, kein Antrag", () => {
    const html = render(100, activeFinancing(COMPLETE));
    expect(html).toContain("ab 500,00 €");
    expect(html).not.toContain("Jetzt finanzieren");
  });
});

describe("API", () => {
  let f: Fixture;
  const put = (json: unknown, slug = "alpha") =>
    financingApi.PUT(req("/", { method: "PUT", json }), slugParams(slug));
  const get = (slug = "alpha") => financingApi.GET(req("/"), slugParams(slug));

  beforeAll(async () => {
    f = await seed();
  });
  beforeEach(() => {
    session.adminId = f.superAdmin.id;
  });

  it("Standard: aus und leer", async () => {
    const body = await (await get()).json();
    expect(body).toMatchObject({ enabled: false, provider: null, termsMonths: [] });
    expect(body.problems.length).toBeGreaterThan(0);
  });

  it("nur Superadmin – auch der eigene Mandanten-Admin nicht", async () => {
    session.adminId = f.a.admin.id;
    expect((await get()).status).toBe(403);
    expect((await put(COMPLETE)).status).toBe(403);
    session.adminId = null;
    expect((await put(COMPLETE)).status).toBe(401);
    expect(await prisma.tenantFinancing.count()).toBe(0);
  });

  it("Einschalten nur vollständig", async () => {
    const res = await put({ ...COMPLETE, legalText: "" });
    expect(res.status).toBe(400);
    expect((await res.json()).problems).toContain("Pflichttext fehlt");
    expect(await prisma.tenantFinancing.count()).toBe(0);
  });

  it("unvollständig speichern geht, solange aus", async () => {
    const res = await put({ enabled: false, provider: "Testbank" });
    expect(res.status).toBe(200);
    expect((await res.json()).problems.length).toBeGreaterThan(0);
  });

  it("vollständig einschalten; Rechner-API liefert die Konfiguration, andere Mandanten nicht", async () => {
    const res = await put({ ...COMPLETE, extra: "ignoriert", tenantId: f.b.tenant.id });
    expect(res.status).toBe(200);
    const row = await prisma.tenantFinancing.findUniqueOrThrow({ where: { tenantId: f.a.tenant.id } });
    expect(row).toMatchObject({ enabled: true, termsMonths: [6, 12, 24], updatedById: f.superAdmin.id });
    expect(await prisma.tenantFinancing.count({ where: { tenantId: f.b.tenant.id } })).toBe(0);

    session.adminId = f.a.admin.id;
    const alpha = await (await tenantApi.GET(req("/"), slugParams("alpha"))).json();
    expect(alpha.tenant.financing).toMatchObject({ provider: "Testbank", nominalRateBp: 990 });
    session.adminId = f.b.admin.id;
    const beta = await (await tenantApi.GET(req("/"), slugParams("beta"))).json();
    expect(beta.tenant.financing).toBeNull();
  });

  it("ausschalten blendet aus", async () => {
    await put({ ...COMPLETE, enabled: false });
    session.adminId = f.a.admin.id;
    const alpha = await (await tenantApi.GET(req("/"), slugParams("alpha"))).json();
    expect(alpha.tenant.financing).toBeNull();
  });

  it("unbekannter Mandant: 404", async () => {
    expect((await put(COMPLETE, "gibt-es-nicht")).status).toBe(404);
  });
});

describe("Leitplanken", () => {
  it("kein fest eingebauter Anbieter, Link oder Raten-Rechnung ohne Zins im Code", () => {
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(name)) files.push(p);
      }
    };
    walk(join(__dirname, "..", "src"));
    const offenders = files.filter((p) =>
      /credit4beauty|beautyfinanzierung|total\s*\/\s*months|\[6,\s*12,\s*24\]/i.test(readFileSync(p, "utf8"))
    );
    expect(offenders).toEqual([]);
  });
});
