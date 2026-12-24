/** Phase 4 (rein, ohne DB): Preisarten, Bedingungen, Begriffe, Mengen, Vorlagen, Texte. */
import { describe, expect, it } from "vitest";
import { calculateQuote, quoteServiceFromEuro, type QuoteService } from "@/lib/quote";
import { sanitizeSelection, selectionProblem, toggleSelection, validateConditions, isVisible, type Condition } from "@/lib/conditions";
import { DEFAULT_VOCABULARY, dimensionOf, dimensionValues, parseDimension, parseTerms, tierLabel, vocabularyOf } from "@/lib/terms";
import { clampQuantity, isValidQuantity, parseQuantityInput, quantityLimits } from "@/lib/quantity";
import { INDUSTRY_IDS, TEMPLATES, scalePrice, templateById } from "@/lib/templates";
import { parsePricingFields, pricingDefaults } from "@/lib/serviceFields";
import { lineDetail, linePrice, recurringText, totalText } from "@/lib/lineText";
import { CSV_KEYS, csvHeaders } from "@/lib/csv";

const svc = (id: string, cents: number, extra: Partial<QuoteService> = {}): QuoteService => ({
  id,
  name: id,
  category: "K",
  isPackage: false,
  singleCents: cents,
  tier3Cents: null,
  tier5Cents: null,
  ...extra,
});

describe("Preisarten im Rechenkern", () => {
  it("Festpreis zählt nicht für die Staffel und hat keine Ersparnis", () => {
    const q = calculateQuote([
      svc("a", 10000, { tier3Cents: 8000 }),
      svc("b", 10000, { tier3Cents: 8000 }),
      svc("f", 5000, { priceType: "fixed" }),
    ]);
    expect(q.lines.map((l) => l.tier)).toEqual(["Area1", "Area1", "Area1"]);
    expect(q.totalCents).toBe(25000);
    expect(q.lines[2]).toMatchObject({ priceType: "fixed", unitCents: 5000, singleCents: 5000 });
  });

  it("Menge × Einheit rechnet ganzzahlig in Tausendsteln, auch mit krummen Mengen", () => {
    const q = calculateQuote([svc("m", 333, { priceType: "quantity", quantity: 12.5, unit: "m²" })]);
    // 3,33 € × 12,5 = 41,625 € → kaufmännisch 41,63 €
    expect(q.lines[0]).toMatchObject({ unitCents: 4163, quantity: 12.5, unit: "m²", unitPriceCents: 333 });
    const big = calculateQuote([svc("m", 99_999_999, { priceType: "quantity", quantity: 100_000 })]);
    expect(big.totalCents).toBe(99_999_999 * 100_000); // BigInt-Pfad, kein Rundungsfehler
    expect(Number.isSafeInteger(big.totalCents)).toBe(true);
  });

  it("Prozent-Zuschlag auf einmalige Leistungen ohne Zuschläge; fester Zuschlag; Mindestpreis", () => {
    const q = calculateQuote([
      svc("a", 10000),
      svc("w", 2000, { priceType: "fixed", interval: "month" }),
      svc("z", 0, { priceType: "surcharge", surchargeBp: 1500 }),
      svc("fz", 2500, { priceType: "surcharge" }),
      svc("min", 1000, { priceType: "fixed", minCents: 4000 }),
    ]);
    const by = Object.fromEntries(q.lines.map((l) => [l.serviceId, l]));
    // Basis = 100 € + 40 € (Mindestpreis) – ohne Abo und ohne andere Zuschläge
    expect(by.z.unitCents).toBe(2100);
    expect(by.fz.unitCents).toBe(2500);
    expect(by.min).toMatchObject({ unitCents: 4000, minApplied: true });
    expect(q.subtotalCents).toBe(10000 + 2100 + 2500 + 4000);
    expect(q.recurring).toEqual([{ interval: "month", subtotalCents: 2000, discountCents: 0, totalCents: 2000 }]);
  });

  it("Mindestpreis gilt auch für Zuschlag und Menge", () => {
    const q = calculateQuote([
      svc("a", 1000),
      svc("z", 0, { priceType: "surcharge", surchargeBp: 1000, minCents: 500 }),
      svc("m", 100, { priceType: "quantity", quantity: 2, minCents: 1500 }),
    ]);
    expect(q.lines[1]).toMatchObject({ unitCents: 500, minApplied: true });
    expect(q.lines[2]).toMatchObject({ unitCents: 1500, minApplied: true });
  });

  it("Rabatt gilt für einmalige und wiederkehrende Summen getrennt", () => {
    const q = calculateQuote(
      [svc("a", 10000), svc("abo", 3333, { priceType: "fixed", interval: "month" }), svc("j", 12000, { priceType: "quantity", quantity: 1, interval: "year" })],
      10
    );
    expect(q).toMatchObject({ subtotalCents: 10000, discountCents: 1000, totalCents: 9000 });
    expect(q.recurring).toEqual([
      { interval: "month", subtotalCents: 3333, discountCents: 333, totalCents: 3000 },
      { interval: "year", subtotalCents: 12000, discountCents: 1200, totalCents: 10800 },
    ]);
  });

  it("wiederkehrend nur bei Festpreis/Menge; Pakete und Staffel ignorieren ein Intervall", () => {
    const q = calculateQuote([svc("t", 1000, { interval: "month" }), svc("p", 1000, { isPackage: true, interval: "month" })]);
    expect(q.recurring).toEqual([]);
    expect(q.totalCents).toBe(2000);
  });

  it("„ab“-Preis markiert Zeile und Summe", () => {
    const q = calculateQuote([svc("a", 1000), svc("b", 1000, { priceFrom: true })]);
    expect(q.priceFrom).toBe(true);
    expect(q.lines[1].priceFrom).toBe(true);
    expect(q.lines[0].priceFrom).toBeUndefined();
  });

  it("Staffelgrenzen je Mandant", () => {
    const rules = { ...calculateQuote([]).rules, tier3At: 2, tier5At: 4 };
    const q = calculateQuote([svc("a", 100, { tier3Cents: 80, tier5Cents: 60 }), svc("b", 100, { tier3Cents: 80, tier5Cents: 60 })], 0, rules);
    expect(q.totalCents).toBe(160);
  });

  it("Standard-Leistung ohne Phase-4-Angaben erzeugt keine neuen Zeilenfelder", () => {
    const q = calculateQuote([quoteServiceFromEuro({ id: "x", name: "x", category: "K", priceSingle: 10, priceType: "tiered", priceFrom: false })]);
    expect(Object.keys(q.lines[0]).sort()).toEqual(["category", "isPackage", "name", "serviceId", "singleCents", "tier", "unitCents"]);
  });
});

describe("Bedingungen", () => {
  const conds: Condition[] = [
    { kind: "requires", serviceId: "wachs", targetId: "wäsche" },
    { kind: "requires", serviceId: "versiegelung", targetId: "wachs" },
    { kind: "excludes", serviceId: "wachs", targetId: "keramik" },
    { kind: "showIf", serviceId: "felgen", targetId: "wäsche" },
    { kind: "showIf", serviceId: "felgen", targetId: "innen" },
  ];

  it("erfordert: transitiv mit auswählen; Abwahl entfernt Abhängige", () => {
    const r = toggleSelection([], "versiegelung", conds);
    expect(r.selection.sort()).toEqual(["versiegelung", "wachs", "wäsche"].sort());
    expect(r.added.sort()).toEqual(["wachs", "wäsche"].sort());
    const off = toggleSelection(r.selection, "wäsche", conds);
    expect(off.selection).toEqual([]);
    expect(off.removed.sort()).toEqual(["versiegelung", "wachs"].sort());
  });

  it("schließt aus: in beide Richtungen, ersetzt die andere Leistung", () => {
    const r = toggleSelection(["keramik"], "wachs", conds);
    expect(r.selection).not.toContain("keramik");
    expect(r.removed).toEqual(["keramik"]);
    const back = toggleSelection(r.selection, "keramik", conds);
    // Wachs fliegt raus, die zuvor mitgewählte Wäsche bleibt
    expect(back.selection.sort()).toEqual(["keramik", "wäsche"].sort());
    expect(back.removed).toEqual(["wachs"]);
  });

  it("zeigt nur wenn: ODER über die Ziele, unsichtbare Auswahl wird blockiert und bereinigt", () => {
    expect(isVisible("felgen", new Set(), conds)).toBe(false);
    expect(isVisible("felgen", new Set(["innen"]), conds)).toBe(true);
    expect(toggleSelection([], "felgen", conds).blocked).toBeTruthy();
    const r = toggleSelection(["innen", "felgen"], "innen", conds);
    expect(r.selection).toEqual([]);
  });

  it("fehlende Voraussetzung außerhalb der wählbaren Leistungen blockiert", () => {
    const r = toggleSelection([], "wachs", conds, new Set(["wachs"]));
    expect(r.blocked).toContain("erfordert");
    expect(r.selection).toEqual([]);
  });

  it("Server: selectionProblem erkennt jede Verletzung; sanitize repariert gespeicherte Auswahl", () => {
    expect(selectionProblem(["wachs"], conds)).toMatchObject({ kind: "requires" });
    expect(selectionProblem(["wachs", "wäsche", "keramik"], conds)).toMatchObject({ kind: "excludes" });
    expect(selectionProblem(["felgen"], conds)).toMatchObject({ kind: "showIf" });
    expect(selectionProblem(["wachs", "wäsche"], conds)).toBeNull();
    expect(sanitizeSelection(["keramik", "wäsche", "wachs", "felgen"], conds).sort()).toEqual(["felgen", "keramik", "wäsche"].sort());
  });

  it("Prüfung beim Speichern", () => {
    const m = new Map([
      ["a", { name: "A", gender: "SUV" }],
      ["b", { name: "B", gender: "SUV" }],
      ["c", { name: "C", gender: "SUV" }],
      ["x", { name: "X", gender: "Kleinwagen" }],
    ]);
    expect(validateConditions([{ kind: "requires", serviceId: "a", targetId: "a" }], m)).toContain("sich selbst");
    expect(validateConditions([{ kind: "requires", serviceId: "a", targetId: "x" }], m)).toContain("verschiedenen");
    expect(validateConditions([{ kind: "requires", serviceId: "a", targetId: "b" }, { kind: "excludes", serviceId: "b", targetId: "a" }], m)).toContain("zugleich");
    expect(
      validateConditions(
        [
          { kind: "requires", serviceId: "a", targetId: "b" },
          { kind: "requires", serviceId: "a", targetId: "c" },
          { kind: "excludes", serviceId: "b", targetId: "c" },
        ],
        m
      )
    ).toContain("nie wählbar");
    expect(validateConditions([{ kind: "requires", serviceId: "a", targetId: "b" }, { kind: "showIf", serviceId: "c", targetId: "a" }], m)).toBeNull();
  });
});

describe("Begriffe und Dimension", () => {
  it("Standard = bisherige Beauty-Begriffe", () => {
    const v = vocabularyOf({ terms: null, dimensionLabel: "Geschlecht", dimensionOptions: ["Frau", "Mann"], tier3At: 3, tier5At: 5 });
    expect(v).toEqual(DEFAULT_VOCABULARY);
    expect(tierLabel(v.terms, 3)).toBe("ab 3 Areale");
  });

  it("ohne Dimension: ein leerer Wert", () => {
    expect(dimensionOf({ dimensionLabel: null, dimensionOptions: [] })).toBeNull();
    expect(dimensionValues(null)).toEqual([""]);
  });

  it("Eingaben werden geprüft", () => {
    expect(parseTerms({ item: "Leistung" })).toMatchObject({ ok: true });
    expect(parseTerms({ item: "<b>" }).ok).toBe(false);
    expect(parseTerms({ item: "x".repeat(41) }).ok).toBe(false);
    expect(parseDimension(null)).toEqual({ ok: true, value: null });
    expect(parseDimension({ label: "Fahrzeug", options: ["SUV"] }).ok).toBe(false);
    expect(parseDimension({ label: "Fahrzeug", options: ["SUV", "suv"] }).ok).toBe(false);
    expect(parseDimension({ label: "Fahrzeug", options: [" SUV ", "Kombi"] })).toEqual({ ok: true, value: { label: "Fahrzeug", options: ["SUV", "Kombi"] } });
  });
});

describe("Mengen", () => {
  const l = quantityLimits({ quantityMin: 10, quantityMax: 500, quantityStep: 5 });
  it("Raster ab Minimum, Grenzen, Eingabe mit Komma", () => {
    expect(isValidQuantity(10, l)).toBe(true);
    expect(isValidQuantity(15, l)).toBe(true);
    expect(isValidQuantity(12, l)).toBe(false);
    expect(isValidQuantity(505, l)).toBe(false);
    expect(isValidQuantity(0.0001, quantityLimits({}))).toBe(false);
    expect(clampQuantity(12, l)).toBe(10);
    expect(clampQuantity(9999, l)).toBe(500);
    expect(parseQuantityInput("12,5")).toBe(12.5);
    expect(Number.isNaN(parseQuantityInput("1e3"))).toBe(true);
  });
});

describe("Preisfelder der Verwaltung", () => {
  const base = { ...pricingDefaults(), isPackage: false };
  it("Regeln je Preisart", () => {
    expect(parsePricingFields({ priceType: "quantity" }, base).ok).toBe(false); // Einheit fehlt
    expect(parsePricingFields({ priceType: "quantity", unit: "m²" }, base).ok).toBe(true);
    expect(parsePricingFields({ priceType: "quantity", unit: "m²", quantityMin: 10, quantityMax: 5 }, base).ok).toBe(false);
    expect(parsePricingFields({ recurringInterval: "month" }, base).ok).toBe(false); // Staffel
    expect(parsePricingFields({ priceType: "fixed", recurringInterval: "month" }, base).ok).toBe(true);
    expect(parsePricingFields({ priceType: "fixed" }, base, true).ok).toBe(false); // Paket
    expect(parsePricingFields({ priceType: "bogus" }, base).ok).toBe(false);
    expect(parsePricingFields({ surchargePercent: 2000 }, base).ok).toBe(false);
  });
});

describe("Branchenvorlagen", () => {
  it("alle geforderten Branchen sind vorhanden", () => {
    expect(INDUSTRY_IDS).toEqual(expect.arrayContaining(["beauty", "auto", "cleaning", "moving", "painting"]));
    expect(templateById("nope")).toBeNull();
  });

  for (const t of TEMPLATES) {
    it(`${t.id}: Bezüge, Preisarten und Bedingungen sind gültig`, () => {
      expect(parseTerms(t.terms).ok).toBe(true);
      if (t.dimension) expect(parseDimension({ label: t.dimension.label, options: t.dimension.options.map((o) => o.value) }).ok).toBe(true);
      expect(t.tiers.tier3At).toBeLessThan(t.tiers.tier5At);
      const all = t.categories.flatMap((c) => c.services);
      const names = new Set(all.map((s) => s.name));
      expect(names.size, "Namen eindeutig").toBe(all.length);
      const conds: Condition[] = [];
      for (const s of all) {
        for (const n of [...(s.packageOf ?? []), ...(s.requires ?? []), ...(s.excludes ?? []), ...(s.showIf ?? [])]) {
          expect(names.has(n), `${s.name} → ${n}`).toBe(true);
        }
        for (const [kind, list] of [["requires", s.requires], ["excludes", s.excludes], ["showIf", s.showIf]] as const) {
          for (const n of list ?? []) conds.push({ kind, serviceId: s.name, targetId: n });
        }
        const fields = {
          priceType: s.packageOf ? "tiered" : s.type ?? "tiered",
          unit: s.unit ?? null,
          quantityMin: s.qMin ?? null,
          quantityMax: s.qMax ?? null,
          quantityStep: s.qStep ?? null,
          surchargePercent: s.surchargePercent ?? null,
          minPrice: s.minPrice ?? null,
          recurringInterval: s.interval ?? null,
          priceFrom: Boolean(s.from),
        };
        expect(parsePricingFields(fields, { ...pricingDefaults(), isPackage: Boolean(s.packageOf) }), s.name).toMatchObject({ ok: true });
        expect(s.price, s.name).toBeGreaterThanOrEqual(0);
      }
      const m = new Map(all.map((s) => [s.name, { name: s.name, gender: "" }]));
      expect(validateConditions(conds, m)).toBeNull();
    });
  }

  it("Preisfaktor je Dimensionswert rundet auf ganze Euro", () => {
    expect(scalePrice(100, 1.15)).toBe(115);
    expect(scalePrice(99, 1)).toBe(99);
  });
});

describe("Texte für Zeilen und Summen", () => {
  it("Menge, Zuschlag, Intervall und „ab“", () => {
    expect(lineDetail({ priceType: "quantity", quantity: 12.5, unit: "m²", unitPriceCents: 450 })).toContain("12,5 m²");
    expect(lineDetail({ priceType: "surcharge", surchargeBp: 1500 })).toContain("15");
    expect(linePrice({ unitCents: 2000, priceFrom: true, interval: "month" })).toMatch(/^ab 20,00\s€ \/ Monat$/);
    expect(recurringText({ interval: "month", subtotalCents: 2000, discountCents: 0, totalCents: 2000 })).toMatch(/monatlich/i);
    expect(totalText(100, true)).toMatch(/^ab /);
  });
});

describe("CSV-Überschriften", () => {
  it("Beauty: die ersten 9 Spalten bleiben wie bisher; andere Branchen nutzen ihre Begriffe", () => {
    const row = (v: Parameters<typeof csvHeaders>[0]) => CSV_KEYS.map((k) => csvHeaders(v)[k]);
    expect(row(DEFAULT_VOCABULARY).slice(0, 9).join(";")).toBe("ID;Geschlecht;Behandlungsart;Name;ab 5 Areale;ab 3 Areale;Einzelpreis;Reihenfolge;Aktiv");
    const auto = templateById("auto")!;
    const v = { terms: auto.terms, dimension: auto.dimension && { label: auto.dimension.label, options: auto.dimension.options.map((o) => o.value) }, tiers: auto.tiers };
    const h = row(v);
    expect(h).toContain(auto.terms.category);
    expect(h.length).toBe(18);
  });
});
