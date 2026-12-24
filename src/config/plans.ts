/**
 * Tarife und Limits – reine Konfiguration.
 *
 * ENTSCHEIDUNG (offen): Preise und Leistungsumfang der Tarife legt der Betreiber fest.
 * Bis dahin gibt es nur den Tarif "standard" ohne Preis und ohne Limits, damit sich für
 * bestehende Mandanten nichts ändert.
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
    label: "Standard",
    monthlyPriceCents: null,
    limits: { services: null, team: null, publicCalculator: true, webhook: true },
  },
};
