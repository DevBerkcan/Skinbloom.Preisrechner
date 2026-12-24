/**
 * Tarife und Limits – reine Konfiguration.
 *
 * ENTSCHEIDUNG (2026-12-24): ein einziger Tarif "Gentle Calc" für 29 €/Monat, alles enthalten,
 * keine Limits. Der Schlüssel bleibt "standard", weil bestehende Mandanten darauf verweisen.
 * Der Betreiber ist Kleinunternehmer (§ 19 UStG): Preise sind Endpreise ohne Umsatzsteuer.
 * Der Preis wird nur angezeigt; abgerechnet wird außerhalb von Gentle Calc.
 *
 * Ohne Code-Änderung überschreibbar per Umgebungsvariable PLANS_JSON, z. B.
 *   PLANS_JSON='{"start":{"label":"Start","monthlyPriceCents":2900,"limits":{"services":50,"team":2,"publicCalculator":false,"webhook":false}}}'
 * Der Tarif "standard" bleibt immer vorhanden (Rückfall für unbekannte Tarif-Schlüssel).
 *
 * Limits: Zahl = Höchstwert, null = unbegrenzt; Funktionen: true = enthalten.
 */
export interface PlanLimits {
  /** aktive und inaktive Leistungen je Mandant */
  services: number | null;
  /** Zugänge (Inhaber + Mitarbeiter, inkl. offener Einladungen) */
  team: number | null;
  /** öffentlicher Rechner / Widget */
  publicCalculator: boolean;
  /** Webhook an Buchungssysteme */
  webhook: boolean;
}

export interface Plan {
  label: string;
  /** Monatspreis in Cent; null = noch nicht festgelegt */
  monthlyPriceCents: number | null;
  limits: PlanLimits;
}

export const DEFAULT_PLANS: Record<string, Plan> = {
  standard: {
    label: "Gentle Calc",
    monthlyPriceCents: 2900,
    limits: { services: null, team: null, publicCalculator: true, webhook: true },
  },
};

/** Hinweis zu allen Preisen (Kleinunternehmerregelung). */
export const PRICE_NOTE = "Endpreis, gemäß § 19 UStG wird keine Umsatzsteuer berechnet";
