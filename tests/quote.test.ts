/** Phase 2: Rechenkern – reine Funktion in Cent. Keine Datenbank nötig. */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_RULES,
  calculateQuote,
  percentToBp,
  quoteServiceFromEuro,
  tierForCount,
  toCents,
  type QuoteRules,
  type QuoteService,
} from "@/lib/quote";
import { priceForTier, quoteFor, tierForItems, totalFor } from "@/lib/pricing";
import type { Treatment } from "@/app/types/types";

const svc = (
  id: string,
  single: number,
  tier3: number | null = null,
  tier5: number | null = null,
  extra: Partial<QuoteService> = {}
): QuoteService => ({
  id,
  name: id,
  category: "Laser",
  isPackage: false,
  singleCents: toCents(single),
  tier3Cents: tier3 === null ? null : toCents(tier3),
  tier5Cents: tier5 === null ? null : toCents(tier5),
  ...extra,
});

/**
 * Referenzfall ALANUR, Frau. Preise aus der ursprünglichen Preisliste im Repository
 * (src/app/data.ts in der Git-Historie): Einzel / ab 3 / ab 5.
 */
const REFERENCE = [
  svc("Gesicht", 71, 60, 53),
  svc("Kinn", 35, 30, 26),
  svc("Nacken", 59, 50, 44),
  svc("Hals", 47, 40, 37),
  svc("Hände", 35, 30, 26),
];

describe("Referenzfall Gesicht, Kinn, Nacken, Hals, Hände (ALANUR, Frau)", () => {
  it("247 € einzeln, 186 € mit Staffel, 167,40 € bei 10 % Rabatt", () => {
    const q = calculateQuote(REFERENCE, 10);
    expect(q.singleTotalCents).toBe(24_700);
    expect(q.subtotalCents).toBe(18_600);
    expect(q.discountCents).toBe(1_860);
    expect(q.totalCents).toBe(16_740);
    expect(q.lines.every((l) => l.tier === "Area5")).toBe(true);
    expect(q.lines.map((l) => l.unitCents)).toEqual([5300, 2600, 4400, 3700, 2600]);
  });

  it("dasselbe über den Adapter des Rechners (Treatment-Format)", () => {
    const treatments: Treatment[] = REFERENCE.map((s) => ({
      id: s.id,
      name: s.name,
      pricing: {
        "Einzelpreis pro Behandlung": s.singleCents / 100,
        "ab 3 Areale": s.tier3Cents! / 100,
        "ab 5 Areale": s.tier5Cents! / 100,
      },
    }));
    const q = quoteFor(treatments.map((treatment) => ({ treatment, category: "Laser" })), 10);
    expect([q.singleTotalCents, q.subtotalCents, q.totalCents]).toEqual([24_700, 18_600, 16_740]);
    expect(totalFor(treatments)).toBe(186);
  });
});

describe("Staffelgrenzen", () => {
  it.each([
    [0, "Area1"],
    [1, "Area1"],
    [2, "Area1"],
    [3, "Area3"],
    [4, "Area3"],
    [5, "Area5"],
    [9, "Area5"],
  ])("%i Areale → %s", (n, tier) => {
    expect(tierForCount(n)).toBe(tier);
    const q = calculateQuote(Array.from({ length: n }, (_, i) => svc(`s${i}`, 100, 80, 60)));
    expect(q.lines.every((l) => l.tier === tier)).toBe(true);
  });

  it("2 → 3: Wechsel auf ab 3; 4 → 5: Wechsel auf ab 5", () => {
    const items = Array.from({ length: 5 }, (_, i) => svc(`s${i}`, 100, 80, 60));
    expect(calculateQuote(items.slice(0, 2)).subtotalCents).toBe(20_000);
    expect(calculateQuote(items.slice(0, 3)).subtotalCents).toBe(24_000);
    expect(calculateQuote(items.slice(0, 4)).subtotalCents).toBe(32_000);
    expect(calculateQuote(items.slice(0, 5)).subtotalCents).toBe(30_000);
  });
});

describe("fehlende Staffelpreise", () => {
  it("ohne ab-3-Preis gilt in Stufe 3 der Einzelpreis", () => {
    const q = calculateQuote([svc("a", 100, 80), svc("b", 50), svc("c", 70, 60)]);
    expect(q.lines.map((l) => l.unitCents)).toEqual([8000, 5000, 6000]);
  });

  it("ohne ab-5-Preis gilt in Stufe 5 der Einzelpreis (heutiges Verhalten, nicht ab 3)", () => {
    const items = [svc("a", 100, 80), svc("b", 100, 80, 70), svc("c", 100), svc("d", 100), svc("e", 100)];
    expect(calculateQuote(items).lines.map((l) => l.unitCents)).toEqual([10_000, 7_000, 10_000, 10_000, 10_000]);
  });

  it("Regel-Option tier5Fallback 'tier3' (ENTSCHEIDUNG 1.4 offen, nicht aktiv)", () => {
    const rules: QuoteRules = { ...DEFAULT_RULES, tier5Fallback: "tier3" };
    const items = [svc("a", 100, 80), svc("b", 100), svc("c", 100), svc("d", 100), svc("e", 100)];
    expect(calculateQuote(items, 0, rules).lines[0].unitCents).toBe(8_000);
    expect(DEFAULT_RULES.tier5Fallback).toBe("single");
  });

  it("0 und negative Werte gelten als kein Preis", () => {
    const q = calculateQuote([svc("a", 100, 0, 0), svc("b", 100), svc("c", 100)]);
    expect(q.lines[0].unitCents).toBe(10_000);
    expect(quoteServiceFromEuro({ id: "x", name: "x", category: "c", priceSingle: 10, priceArea3: 0, priceArea5: -5 })).toMatchObject({
      tier3Cents: null,
      tier5Cents: null,
    });
  });
});

describe("gemischte Kategorien", () => {
  const mixed = [svc("a", 100, 80), svc("b", 100, 80), svc("c", 100, 80, null, { category: "Hydrafacial" })];

  it("heute: Areale aller Kategorien zählen zusammen", () => {
    const q = calculateQuote(mixed);
    expect(q.lines.map((l) => l.tier)).toEqual(["Area3", "Area3", "Area3"]);
    expect(q.subtotalCents).toBe(24_000);
  });

  it("Regel-Option 'je Kategorie' (ENTSCHEIDUNG 1.4 offen, nicht aktiv)", () => {
    const q = calculateQuote(mixed, 0, { ...DEFAULT_RULES, tierScope: "category" });
    expect(q.lines.map((l) => l.tier)).toEqual(["Area1", "Area1", "Area1"]);
    expect(q.subtotalCents).toBe(30_000);
    expect(DEFAULT_RULES.tierScope).toBe("all");
  });
});

describe("Pakete", () => {
  const pkg = svc("Paket", 250, 200, 150, { isPackage: true });

  it("Festpreis, auch wenn eine Staffel erreicht ist", () => {
    const q = calculateQuote([svc("a", 100, 80, 60), svc("b", 100, 80, 60), svc("c", 100, 80, 60), svc("d", 100, 80, 60), svc("e", 100, 80, 60), pkg]);
    expect(q.lines.at(-1)).toMatchObject({ unitCents: 25_000, tier: "Area1", isPackage: true });
    expect(q.subtotalCents).toBe(5 * 6_000 + 25_000);
  });

  it("zählen nicht für die Staffel", () => {
    const q = calculateQuote([svc("a", 100, 80), svc("b", 100, 80), pkg]);
    expect(q.lines.map((l) => l.tier)).toEqual(["Area1", "Area1", "Area1"]);
    expect(q.subtotalCents).toBe(45_000);
  });
});

describe("Rabatt", () => {
  it.each([
    [0, 0, 18_600],
    [10, 1_860, 16_740],
    [100, 18_600, 0],
    [12.5, 2_325, 16_275],
    [33.33, 6_199, 12_401], // 6199,38 → 6199
  ])("%s %% → Rabatt %i Cent, Summe %i Cent", (pct, discount, total) => {
    const q = calculateQuote(REFERENCE, pct);
    expect(q.discountCents).toBe(discount);
    expect(q.totalCents).toBe(total);
    expect(q.discountCents + q.totalCents).toBe(q.subtotalCents);
  });

  it.each([-1, 100.01, Number.NaN, Number.POSITIVE_INFINITY])("ungültig: %s", (pct) => {
    expect(() => calculateQuote(REFERENCE, pct)).toThrow(RangeError);
  });

  it("Adapter des Rechners behandelt ungültigen Rabatt wie 0", () => {
    expect(quoteFor([], 250).discountBp).toBe(0);
  });
});

describe("Rundung", () => {
  it("Euro → Cent auf die gemeinte Stelle", () => {
    expect(toCents(19.99)).toBe(1999);
    expect(toCents(1.005)).toBe(101);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(449)).toBe(44_900);
    expect(() => toCents(Number.NaN)).toThrow(RangeError);
  });

  it("Prozent → Basispunkte", () => {
    expect(percentToBp(12.34)).toBe(1234);
    expect(percentToBp(0.07)).toBe(7);
    expect(percentToBp(100)).toBe(10_000);
  });

  it("halbe Cent werden kaufmännisch aufgerundet", () => {
    expect(calculateQuote([svc("a", 10.05)], 50).discountCents).toBe(503); // 502,5 → 503
    expect(calculateQuote([svc("a", 10.03)], 50).discountCents).toBe(502); // 501,5 → 502
    expect(calculateQuote([svc("a", 33.33)], 12.5).discountCents).toBe(417); // 416,625 → 417
    expect(calculateQuote([svc("a", 33.33)], 1).discountCents).toBe(33); // 33,33 → 33
  });

  it("Summen sind exakt – keine Gleitkomma-Reste", () => {
    const q = calculateQuote([svc("a", 0.1), svc("b", 0.2), svc("c", 19.99)]);
    expect(q.subtotalCents).toBe(2029);
    expect(Number.isInteger(q.totalCents)).toBe(true);
  });
});

describe("Kompatibilität: neuer Kern rechnet wie die bisherige Logik", () => {
  /** Die Euro-Rechnung vor Phase 2, unverändert nachgebaut. */
  function legacyTotal(items: QuoteService[]): number {
    const counted = items.filter((s) => !s.isPackage).length;
    const tier = counted >= 5 ? 5 : counted >= 3 ? 3 : 1;
    const euro = (c: number | null) => (c === null ? undefined : c / 100);
    const sum = items.reduce((acc, s) => {
      const single = s.singleCents / 100;
      if (s.isPackage) return acc + single;
      if (tier === 5) return acc + (euro(s.tier5Cents) ?? single);
      if (tier === 3) return acc + (euro(s.tier3Cents) ?? single);
      return acc + single;
    }, 0);
    return Math.round(sum * 100) / 100;
  }

  it("500 zufällige Auswahlen mit identischer Summe", () => {
    let seed = 42;
    const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const price = () => Math.round(rand() * 50_000) / 100;
    for (let run = 0; run < 500; run++) {
      const n = Math.floor(rand() * 9);
      const items = Array.from({ length: n }, (_, i) =>
        svc(`s${i}`, price(), rand() < 0.3 ? null : price(), rand() < 0.4 ? null : price(), { isPackage: rand() < 0.15 })
      );
      expect(calculateQuote(items).subtotalCents, `Lauf ${run}`).toBe(Math.round(legacyTotal(items) * 100));
    }
  });

  it("Helfer des Rechners nutzen den Kern", () => {
    const t: Treatment = { id: "x", name: "x", pricing: { "Einzelpreis pro Behandlung": 71, "ab 3 Areale": 60 } };
    expect(priceForTier(t, "Area5")).toBe(71);
    expect(priceForTier(t, "Area3")).toBe(60);
    expect(tierForItems([t, t, t])).toBe("Area3");
  });
});
