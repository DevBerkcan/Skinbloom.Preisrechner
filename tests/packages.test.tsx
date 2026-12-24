/**
 * Phase 1.5: Pakete schließen sich mit ihren Einzelleistungen aus, werden bei
 * Überschneidung gemeldet, bei Ersparnis vorgeschlagen und zählen nicht für die Staffel.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { Treatment } from "@/app/types/types";
import PricingTable from "@/components/PricingTable";
import { packageAdvice, switchToPackage, tierForItems, totalFor } from "@/lib/pricing";
import { transformToGenderPricingData } from "@/lib/transformPricingData";

const single = (id: string, price: number, tier3?: number, tier5?: number): Treatment => ({
  id,
  name: id,
  pricing: {
    "Einzelpreis pro Behandlung": price,
    ...(tier3 ? { "ab 3 Areale": tier3 } : {}),
    ...(tier5 ? { "ab 5 Areale": tier5 } : {}),
  },
});
const pkg = (id: string, price: number, items: Treatment[], sessions = 1): Treatment => ({
  id,
  name: id,
  pricing: { "Einzelpreis pro Behandlung": price },
  package: { itemIds: items.map((i) => i.id), itemNames: items.map((i) => i.name), sessions },
});

// Demo-Fall aus der Prüfung
const achseln = single("Achseln", 30);
const bikini = single("Deep Bikini", 50);
const beine = single("Beine", 70);
const paket = pkg("Paket Achseln + Deep Bikini + Beine", 125, [achseln, bikini, beine]);
const catalog = [achseln, bikini, beine, paket];

describe("Demo-Fall: Paket plus Einzelleistungen", () => {
  it("alles zusammen gewählt → Warnung, Wechsel ergibt 125 € statt 275 €", () => {
    const selection = [achseln, bikini, beine, paket];
    expect(totalFor(selection)).toBe(275);
    const [advice, ...rest] = packageAdvice(selection, catalog);
    expect(rest).toEqual([]);
    expect(advice).toMatchObject({ kind: "overlap", savings: 150 });
    expect(advice.kind === "overlap" && advice.duplicates.map((d) => d.id)).toEqual(["Achseln", "Deep Bikini", "Beine"]);
    expect(totalFor(switchToPackage(selection, paket))).toBe(125);
  });

  it("nur die drei Einzelleistungen → Paket wird aktiv vorgeschlagen (spart 25 €)", () => {
    const advice = packageAdvice([achseln, bikini, beine], catalog);
    expect(advice).toEqual([expect.objectContaining({ kind: "cheaper", savings: 25 })]);
    expect(switchToPackage([achseln, bikini, beine], paket).map((t) => t.id)).toEqual([paket.id]);
  });

  it("Teilauswahl, bei der das Paket teurer wäre → kein Vorschlag", () => {
    expect(packageAdvice([achseln], catalog)).toEqual([]); // 30 € < 125 €
  });

  it("Paket allein → keine Hinweise", () => {
    expect(packageAdvice([paket], catalog)).toEqual([]);
  });

  it("nach dem Wechsel bleiben fremde Leistungen erhalten", () => {
    const kinn = single("Kinn", 25);
    const after = switchToPackage([achseln, kinn, paket], paket);
    expect(after.map((t) => t.id).sort()).toEqual(["Kinn", paket.id].sort());
  });
});

describe("Staffel und Pakete", () => {
  it("Pakete zählen nicht als Areal", () => {
    const a = single("A", 40, 35);
    const b = single("B", 40, 35);
    expect(tierForItems([a, b, paket])).toBe("Area1");
    expect(totalFor([a, b, paket])).toBe(40 + 40 + 125);
    expect(tierForItems([a, b, single("C", 40, 35)])).toBe("Area3");
  });

  it("Paketpreis bleibt fest, auch wenn Staffel greift", () => {
    const many = ["A", "B", "C", "D", "E"].map((n) => single(n, 40, 35, 30));
    expect(totalFor([...many, paket])).toBe(5 * 30 + 125);
  });

  it("Vorschlag nur, wenn die Gesamtsumme inkl. Staffel-Effekt sinkt", () => {
    // 5 Areale à 40 € (ab 5: 20 €) = 100 €. Paket für A+B zu 39 € scheint günstiger als 2 × 40 €,
    // aber danach bleiben 3 Areale (ab 3 = Einzelpreis 40 €): 39 + 120 = 159 € > 100 €.
    const five = ["A", "B", "C", "D", "E"].map((n) => single(n, 40, undefined, 20));
    const ab = pkg("Paket A+B", 39, five.slice(0, 2));
    expect(totalFor(five)).toBe(100);
    expect(packageAdvice(five, [...five, ab])).toEqual([]);
  });

  it("Mehr-Sitzungen-Paket billiger als eine Einzelsitzung wird vorgeschlagen (Datenfehler-Fall LaserMe Dekolleté)", () => {
    const deko = single("Dekolleté", 450);
    const dreier = pkg("Dekolleté 3er-Paket", 449, [deko], 3);
    expect(packageAdvice([deko], [deko, dreier])).toEqual([expect.objectContaining({ kind: "cheaper", savings: 1 })]);
  });
});

describe("Anzeige und Laden", () => {
  it("Preistabelle kennzeichnet Pakete mit Sitzungen und Inhalt, ohne Staffelpreise", () => {
    const html = renderToStaticMarkup(
      <PricingTable
        selectedItems={[]}
        selectedGender="Frau"
        selectedTreatment="Laser"
        addItemToCart={() => {}}
        pricingData={{ Frau: { Laser: [single("Achseln", 40, 35), pkg("3er Achseln", 99, [single("Achseln", 40)], 3)] } }}
      />
    );
    expect(html).toContain("Paket · 3 Sitzungen");
    expect(html).toContain("enthält: Achseln");
  });

  it("Paket-Infos kommen aus der Datenbank in den Rechner", () => {
    const base = { gender: "Frau", serviceTypeId: "k", serviceType: { id: "k", name: "Laser" }, priceArea5: null, priceArea3: null, sortOrder: 0, isActive: true };
    const data = transformToGenderPricingData([
      { ...base, id: "s1", name: "Achseln", priceSingle: 30 },
      { ...base, id: "p1", name: "Paket", priceSingle: 125, isPackage: true, sessions: 6, packageItems: [{ service: { id: "s1", name: "Achseln" } }] },
    ]);
    const [a, p] = data.Frau.Laser;
    expect(a.package).toBeUndefined();
    expect(p.package).toEqual({ itemIds: ["s1"], itemNames: ["Achseln"], sessions: 6 });
  });
});
