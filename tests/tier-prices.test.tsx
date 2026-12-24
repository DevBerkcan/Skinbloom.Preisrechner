/**
 * Phase 1.3: Leere Staffelpreise erscheinen nicht als "0 €", Spalten ohne Werte
 * werden ausgeblendet, Staffel-Hinweise nur bei echter Ersparnis.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Treatment } from "@/app/types/types";
import PricingTable from "@/components/PricingTable";
import { nextTierHint, normalizeTierPrice, priceForTier, tierColumns, validPrice } from "@/lib/pricing";
import { transformToGenderPricingData } from "@/lib/transformPricingData";

const t = (name: string, single: number, tier3?: number, tier5?: number): Treatment => ({
  id: name,
  name,
  pricing: {
    "Einzelpreis pro Behandlung": single,
    ...(tier3 !== undefined ? { "ab 3 Areale": tier3 } : {}),
    ...(tier5 !== undefined ? { "ab 5 Areale": tier5 } : {}),
  },
});

function renderTable(treatments: Treatment[]) {
  const html = renderToStaticMarkup(
    <PricingTable
      selectedItems={[]}
      selectedGender="Frau"
      selectedTreatment="Kategorie"
      addItemToCart={() => {}}
      pricingData={{ Frau: { Kategorie: treatments } }}
    />
  ).replace(/\u00a0/g, " "); // Intl trennt Betrag und € mit geschütztem Leerzeichen
  const headers = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1].trim()).filter(Boolean);
  return { html, headers };
}

describe("Preis-Hilfsfunktionen", () => {
  it("0, null, leer und Unsinn sind kein Preis", () => {
    for (const v of [0, null, undefined, "", -5, NaN, Infinity, "12"]) expect(validPrice(v)).toBeUndefined();
    expect(validPrice(12.5)).toBe(12.5);
  });

  it("API-Eingaben werden normalisiert (leer/0 → null, \"12,50\" → 12.5)", () => {
    expect(normalizeTierPrice(0)).toBeNull();
    expect(normalizeTierPrice("")).toBeNull();
    expect(normalizeTierPrice(null)).toBeNull();
    expect(normalizeTierPrice(undefined)).toBeNull();
    expect(normalizeTierPrice("12,50")).toBe(12.5);
    expect(normalizeTierPrice(40)).toBe(40);
  });

  it("Staffelpreis fehlt → Einzelpreis (Summe unverändert wie bisher)", () => {
    const noTier = t("Aquafacial", 156, 0, 0);
    expect(priceForTier(noTier, "Area1")).toBe(156);
    expect(priceForTier(noTier, "Area3")).toBe(156);
    expect(priceForTier(noTier, "Area5")).toBe(156);
    const tiered = t("Achseln", 40, 35, 30);
    expect([priceForTier(tiered, "Area1"), priceForTier(tiered, "Area3"), priceForTier(tiered, "Area5")]).toEqual([40, 35, 30]);
  });

  it("Datenbankwert 0 wird beim Laden zu 'kein Staffelpreis'", () => {
    const data = transformToGenderPricingData([
      { id: "s1", gender: "Frau", serviceTypeId: "k", serviceType: { id: "k", name: "Gesicht" }, name: "Aquafacial",
        priceArea5: 0, priceArea3: null, priceSingle: 156, sortOrder: 0, isActive: true },
    ]);
    const pricing = data.Frau.Gesicht[0].pricing;
    expect(pricing["ab 5 Areale"]).toBeUndefined();
    expect(pricing["ab 3 Areale"]).toBeUndefined();
    expect(pricing["Einzelpreis pro Behandlung"]).toBe(156);
  });
});

describe("Preistabelle", () => {
  it("Kategorie ohne Staffelpreise: keine Staffelspalten, nirgends 0 €", () => {
    const { html, headers } = renderTable([t("Aquafacial", 156, 0, 0), t("Peeling", 89)]);
    expect(headers).toEqual(["Behandlung", "Einzelpreis"]);
    expect(html).not.toMatch(/(^|[^\d,])0(,00)?\s*€/);
    expect(html).toContain("156,00 €");
  });

  it("Einzelne fehlende Staffelpreise erscheinen als –", () => {
    const { html, headers } = renderTable([t("Achseln", 40, 35, 30), t("Kinn", 25)]);
    expect(headers).toEqual(["Behandlung", "ab 5 Areale", "ab 3 Areale", "Einzelpreis"]);
    expect(html).toContain("30,00 €");
    expect(html).toContain("35,00 €");
    expect((html.match(/aria-label="kein Staffelpreis">–/g) ?? []).length).toBe(2);
    expect(html).not.toMatch(/>0(,00)?\s*€/);
  });

  it("Nur 'ab 3' vorhanden → nur diese Staffelspalte", () => {
    expect(renderTable([t("A", 50, 45)]).headers).toEqual(["Behandlung", "ab 3 Areale", "Einzelpreis"]);
    expect(tierColumns([t("A", 50, 45)])).toEqual({ tier3: true, tier5: false });
  });
});

describe("Staffel-Hinweis", () => {
  it("kein Hinweis, wenn keine Leistung Staffelpreise hat", () => {
    expect(nextTierHint([t("Aquafacial", 156)])).toBeNull();
    expect(nextTierHint([t("A", 50), t("B", 60), t("C", 70)])).toBeNull();
  });

  it("Hinweis mit echter Ersparnis auf die bisherige Auswahl", () => {
    // 2 Areale à 40 €, ab 3: 35 €  → noch 1 Areal, spart 2 × 5 €
    expect(nextTierHint([t("A", 40, 35, 30), t("B", 40, 35, 30)])).toEqual({ missing: 1, savings: 10 });
    // 3 Areale (bereits ab 3) → noch 2 bis ab 5, spart 3 × 5 €
    expect(nextTierHint([t("A", 40, 35, 30), t("B", 40, 35, 30), t("C", 40, 35, 30)])).toEqual({ missing: 2, savings: 15 });
  });

  it("nur 'ab 5' gepflegt: Hinweis zielt direkt auf 5 Areale", () => {
    expect(nextTierHint([t("A", 40, undefined, 30)])).toEqual({ missing: 4, savings: 10 });
  });

  it("ab 5 Arealen kein Hinweis mehr", () => {
    const five = ["A", "B", "C", "D", "E"].map((n) => t(n, 40, 35, 30));
    expect(nextTierHint(five)).toBeNull();
  });
});

describe("Summen unverändert gegenüber der bisherigen Logik", () => {
  // Wörtliche Kopie von updatePricing aus homepage.tsx vor Phase 1.3
  const legacyPrice = (treatment: Treatment, pricingType: string) => {
    if (pricingType === "Area5" && treatment.pricing["ab 5 Areale"]) return treatment.pricing["ab 5 Areale"];
    if (pricingType === "Area3" && treatment.pricing["ab 3 Areale"]) return treatment.pricing["ab 3 Areale"];
    return treatment.pricing["Einzelpreis pro Behandlung"] ?? treatment.pricing["Kurspreis"] ?? 0;
  };
  const legacyTier = (n: number) => (n >= 5 ? "Area5" : n >= 3 ? "Area3" : "Area1");

  it("2000 zufällige Auswahlen liefern identische Summen", () => {
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const maybe = () => [undefined, 0, Math.round(rnd() * 300)][Math.floor(rnd() * 3)];
    for (let run = 0; run < 2000; run++) {
      const items = Array.from({ length: 1 + Math.floor(rnd() * 7) }, (_, i) =>
        t(`L${i}`, 1 + Math.round(rnd() * 400), maybe(), maybe())
      );
      const tier = legacyTier(items.length);
      const legacy = items.reduce((s, it) => s + legacyPrice(it, tier), 0);
      const now = items.reduce((s, it) => s + priceForTier(it, tier), 0);
      expect(now).toBe(legacy);
    }
  });
});
