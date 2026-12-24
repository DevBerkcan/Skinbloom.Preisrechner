export type Pricing = {
  [key: string]: number;
};

/** Paket: fester Preis, enthält Einzelleistungen (per ID), zählt nicht für die Staffel. */
export type PackageInfo = {
  itemIds: string[];
  itemNames: string[];
  /** Sitzungen je enthaltener Leistung */
  sessions: number;
};

export type Treatment = {
  id: string;
  name: string;
  pricing: Pricing;
  package?: PackageInfo;
  // --- Phase 4, nur gesetzt wenn abweichend vom Standard (Staffel) ---
  priceType?: "fixed" | "quantity" | "surcharge";
  /** Einheit bei Menge × Einheit */
  unit?: string;
  /** Mengen-Rahmen bei Menge × Einheit */
  quantity?: { min: number; max: number; step: number };
  /** prozentualer Zuschlag */
  surchargePercent?: number;
  minPrice?: number;
  interval?: "week" | "month" | "quarter" | "year";
  priceFrom?: true;
  /** Beispielpreis aus einer Branchenvorlage */
  isExample?: true;
};

export type Service = {
  [serviceType: string]: Treatment[];
};

/** Leistungen je Dimensionswert (z. B. "Frau", "SUV"; "" ohne Dimension) und Kategorie. */
export type GenderPricingData = {
  [gender: string]: Service;
};

/** Wert der Mandanten-Dimension (früher fest "Frau" | "Mann"). */
export type Gender = string;

export type SELECTED_TYPE = {
  id: string;
  gender: Gender;
  /** Menge bei Menge × Einheit */
  quantity?: number;
  area: string;
  treatment: Treatment;
  price: number;
  selectedTreatment: string;
};

export type PRICING_TYPE = "Area1" | "Area3" | "Area5";

export type COMPARISON_ITEM = {
  id: string;
  timestamp: number;
  selectedItems: SELECTED_TYPE[];
  subtotal: number;
  total: number;
  discountPercent: number;
  label: string;
};
