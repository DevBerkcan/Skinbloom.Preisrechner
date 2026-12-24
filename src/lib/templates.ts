/**
 * Branchenvorlagen für neue Mandanten (reine Daten, ohne Server-Abhängigkeit).
 *
 * ALLE PREISE SIND BEISPIELE. Sie werden beim Anlegen als Beispielpreis markiert (isExample) und
 * in Verwaltung und Rechner sichtbar so gekennzeichnet, bis der Betrieb sie ändert oder bestätigt.
 */
import type { ConditionKind } from "@/lib/conditions";
import type { Interval, PriceType } from "@/lib/quote";
import { DEFAULT_TERMS, type Terms } from "@/lib/terms";

export interface TemplateService {
  name: string;
  /** Einzelpreis; bei Menge der Preis je Einheit; beim festen Zuschlag der Betrag */
  price: number;
  tier3?: number;
  tier5?: number;
  type?: PriceType;
  unit?: string;
  qMin?: number;
  qMax?: number;
  qStep?: number;
  surchargePercent?: number;
  minPrice?: number;
  interval?: Interval;
  from?: boolean;
  /** Paket: Namen der enthaltenen Leistungen derselben Vorlage */
  packageOf?: string[];
  /** Bedingungen (Namen derselben Vorlage) */
  requires?: string[];
  excludes?: string[];
  showIf?: string[];
}

export interface TemplateCategory {
  name: string;
  services: TemplateService[];
}

export interface IndustryTemplate {
  id: string;
  label: string;
  description: string;
  terms: Terms;
  /** null = keine Dimension. factor: Preisfaktor je Wert (1 = Grundpreis) */
  dimension: { label: string; options: { value: string; factor: number }[] } | null;
  tiers: { tier3At: number; tier5At: number };
  categories: TemplateCategory[];
}

const NEUTRAL: Terms = {
  item: "Leistung",
  items: "Leistungen",
  category: "Bereich",
  categories: "Bereiche",
  tierUnit: "Leistung",
  tierUnits: "Leistungen",
};

export const TEMPLATES: readonly IndustryTemplate[] = [
  {
    id: "beauty",
    label: "Beauty und Kosmetik",
    description: "Staffelpreise nach Arealen, Pakete, Auswahl nach Geschlecht",
    terms: DEFAULT_TERMS,
    dimension: { label: "Geschlecht", options: [{ value: "Frau", factor: 1 }, { value: "Mann", factor: 1.15 }] },
    tiers: { tier3At: 3, tier5At: 5 },
    categories: [
      {
        name: "Laser-Haarentfernung",
        services: [
          { name: "Oberlippe", price: 49, tier3: 39, tier5: 29 },
          { name: "Achseln", price: 79, tier3: 65, tier5: 55 },
          { name: "Unterschenkel", price: 159, tier3: 135, tier5: 119 },
          { name: "Oberschenkel", price: 179, tier3: 149, tier5: 129 },
          { name: "Rücken", price: 199, tier3: 169, tier5: 149 },
          { name: "Beine komplett (Paket)", price: 289, packageOf: ["Unterschenkel", "Oberschenkel"] },
        ],
      },
      {
        name: "Gesichtsbehandlung",
        services: [
          { name: "Hydrafacial", price: 129, type: "fixed" },
          { name: "Kühlende Maske (Zusatz)", price: 19, type: "fixed", showIf: ["Hydrafacial"] },
          { name: "Microneedling", price: 189, type: "fixed", from: true },
        ],
      },
    ],
  },
  {
    id: "auto",
    label: "Autoaufbereitung und Folierung",
    description: "Preise je Fahrzeugklasse, Zuschläge, Anfahrt nach Kilometern",
    terms: NEUTRAL,
    dimension: {
      label: "Fahrzeugklasse",
      options: [
        { value: "Kleinwagen", factor: 1 },
        { value: "Kompakt- und Mittelklasse", factor: 1.2 },
        { value: "SUV und Van", factor: 1.4 },
        { value: "Transporter", factor: 1.7 },
      ],
    },
    tiers: { tier3At: 3, tier5At: 5 },
    categories: [
      {
        name: "Aufbereitung",
        services: [
          { name: "Außenwäsche von Hand", price: 39, tier3: 35, tier5: 32 },
          { name: "Innenraumreinigung", price: 89, tier3: 79, tier5: 69 },
          { name: "Lackpolitur einstufig", price: 249, tier3: 219, tier5: 199, from: true },
          { name: "Keramikversiegelung", price: 690, type: "fixed", from: true, requires: ["Lackpolitur einstufig"] },
        ],
      },
      {
        name: "Folierung",
        services: [
          { name: "Vollfolierung", price: 2490, type: "fixed", from: true, excludes: ["Dach folieren"] },
          { name: "Dach folieren", price: 390, type: "fixed" },
          { name: "Scheibentönung hinten", price: 290, type: "fixed" },
        ],
      },
      {
        name: "Extras",
        services: [
          { name: "Tierhaarentfernung", price: 49, type: "fixed", showIf: ["Innenraumreinigung"] },
          { name: "Ozonbehandlung", price: 79, type: "fixed" },
          { name: "Hol- und Bringservice", price: 1.2, type: "quantity", unit: "km", qMin: 1, qMax: 200, qStep: 1, minPrice: 25 },
          { name: "Express-Zuschlag", price: 0, type: "surcharge", surchargePercent: 20 },
        ],
      },
    ],
  },
  {
    id: "cleaning",
    label: "Gebäudereinigung",
    description: "Preise je m² und Objektart, monatliche Unterhaltsreinigung, Mindestpreise",
    terms: NEUTRAL,
    dimension: {
      label: "Objektart",
      options: [
        { value: "Büro", factor: 1 },
        { value: "Praxis", factor: 1.15 },
        { value: "Wohnung", factor: 0.95 },
        { value: "Treppenhaus", factor: 0.9 },
      ],
    },
    tiers: { tier3At: 3, tier5At: 5 },
    categories: [
      {
        name: "Regelmäßig",
        services: [
          { name: "Unterhaltsreinigung", price: 2.2, type: "quantity", unit: "m²", qMin: 20, qMax: 5000, qStep: 1, minPrice: 149, interval: "month" },
        ],
      },
      {
        name: "Einmalig",
        services: [
          { name: "Grundreinigung", price: 4.9, type: "quantity", unit: "m²", qMin: 10, qMax: 5000, qStep: 1, minPrice: 199, from: true },
          { name: "Glasreinigung", price: 3.5, type: "quantity", unit: "m²", qMin: 5, qMax: 2000, qStep: 1, minPrice: 89 },
          { name: "Fensterrahmen mitreinigen", price: 49, type: "fixed", showIf: ["Glasreinigung"] },
          { name: "Teppichreinigung", price: 6.5, type: "quantity", unit: "m²", qMin: 5, qMax: 2000, qStep: 1 },
          { name: "Sonderreinigung nach Aufwand", price: 39, type: "quantity", unit: "Std.", qMin: 2, qMax: 100, qStep: 0.5 },
        ],
      },
      {
        name: "Zuschläge",
        services: [{ name: "Sonn- und Feiertagszuschlag", price: 0, type: "surcharge", surchargePercent: 50 }],
      },
    ],
  },
  {
    id: "moving",
    label: "Umzug und Entrümpelung",
    description: "Stunden, Kilometer, m³, Wochenendzuschlag, monatliche Einlagerung",
    terms: NEUTRAL,
    dimension: null,
    tiers: { tier3At: 3, tier5At: 5 },
    categories: [
      {
        name: "Umzug",
        services: [
          { name: "Umzugshelfer", price: 35, type: "quantity", unit: "Helferstunde", qMin: 2, qMax: 200, qStep: 0.5 },
          { name: "Transporter 3,5 t mit Fahrer", price: 149, type: "fixed" },
          { name: "Anfahrt", price: 1.5, type: "quantity", unit: "km", qMin: 1, qMax: 1000, qStep: 1, minPrice: 30 },
          { name: "Möbelmontage", price: 25, type: "quantity", unit: "Stück", qMin: 1, qMax: 100, qStep: 1, requires: ["Umzugshelfer"] },
          { name: "Verpackungsmaterial-Set", price: 59, type: "fixed" },
          { name: "Halteverbotszone", price: 120, type: "fixed" },
        ],
      },
      {
        name: "Entrümpelung",
        services: [
          { name: "Entrümpelung", price: 45, type: "quantity", unit: "m³", qMin: 1, qMax: 500, qStep: 1, minPrice: 199, from: true },
          { name: "Besenreine Übergabe", price: 89, type: "fixed", showIf: ["Entrümpelung"] },
        ],
      },
      {
        name: "Lager und Zuschläge",
        services: [
          { name: "Einlagerung", price: 12, type: "quantity", unit: "m³", qMin: 1, qMax: 200, qStep: 1, interval: "month" },
          { name: "Wochenendzuschlag", price: 0, type: "surcharge", surchargePercent: 25 },
        ],
      },
    ],
  },
  {
    id: "painting",
    label: "Maler und Boden",
    description: "Preise je m² und Stück, Mindestpreise, Zusatzleistungen nur bei passender Auswahl",
    terms: { ...NEUTRAL, category: "Gewerk", categories: "Gewerke" },
    dimension: null,
    tiers: { tier3At: 3, tier5At: 5 },
    categories: [
      {
        name: "Malerarbeiten",
        services: [
          { name: "Wände streichen", price: 8.5, type: "quantity", unit: "m²", qMin: 5, qMax: 2000, qStep: 1, minPrice: 150 },
          { name: "Decke streichen", price: 9.5, type: "quantity", unit: "m²", qMin: 5, qMax: 1000, qStep: 1 },
          { name: "Tapezieren mit Raufaser", price: 14, type: "quantity", unit: "m²", qMin: 5, qMax: 1000, qStep: 1 },
          { name: "Tür lackieren", price: 89, type: "quantity", unit: "Stück", qMin: 1, qMax: 50, qStep: 1 },
        ],
      },
      {
        name: "Bodenarbeiten",
        services: [
          { name: "Laminat verlegen", price: 22, type: "quantity", unit: "m²", qMin: 5, qMax: 1000, qStep: 1, from: true },
          { name: "Vinyl verlegen", price: 26, type: "quantity", unit: "m²", qMin: 5, qMax: 1000, qStep: 1, from: true },
          { name: "Altbelag entfernen", price: 6, type: "quantity", unit: "m²", qMin: 5, qMax: 1000, qStep: 1, showIf: ["Laminat verlegen", "Vinyl verlegen"] },
          { name: "Sockelleisten", price: 9, type: "quantity", unit: "lfm", qMin: 1, qMax: 500, qStep: 1, showIf: ["Laminat verlegen", "Vinyl verlegen"] },
        ],
      },
      {
        name: "Extras",
        services: [
          { name: "Abdeck- und Schutzarbeiten", price: 79, type: "fixed" },
          { name: "Möbel rücken", price: 49, type: "fixed" },
          { name: "Eilzuschlag", price: 0, type: "surcharge", surchargePercent: 15 },
        ],
      },
    ],
  },
  {
    id: "custom",
    label: "Eigene Branche (leer)",
    description: "Neutrale Begriffe, keine Auswahl-Dimension, keine Leistungen",
    terms: NEUTRAL,
    dimension: null,
    tiers: { tier3At: 3, tier5At: 5 },
    categories: [],
  },
];

export const templateById = (id: unknown) => TEMPLATES.find((t) => t.id === id) ?? null;
export const INDUSTRY_IDS = TEMPLATES.map((t) => t.id);

/** Preis mit Faktor: unter 20 € auf 10 Cent, sonst auf volle Euro. */
export function scalePrice(price: number, factor: number): number {
  if (factor === 1) return price;
  const v = price * factor;
  return v < 20 ? Math.round(v * 10) / 10 : Math.round(v);
}

export const exampleNotice = "Beispielpreis – bitte prüfen";
