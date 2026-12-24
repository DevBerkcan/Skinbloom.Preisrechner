/** Browsertaugliche Texte und Grenzen zum Datenschutz (ohne Server-Abhängigkeiten). */

/**
 * Einwilligung für Gesundheitsangaben (Art. 9 Abs. 2 lit. a DSGVO).
 * Entwurf – der endgültige Wortlaut kommt nach anwaltlicher Prüfung.
 * Bei jeder Textänderung die Version hochzählen; gespeichert wird sie je Kunde.
 */
export const HEALTH_CONSENT_VERSION = "2026-12-24-entwurf";
export const HEALTH_CONSENT_TEXT =
  "Die Kundin/der Kunde hat ausdrücklich eingewilligt, dass Angaben zur Gesundheit (z. B. Hauttyp, " +
  "Allergien, Medikamente) zur Planung der Behandlung gespeichert werden. Die Einwilligung kann " +
  "jederzeit widerrufen werden; die Angaben werden dann gelöscht.";

export const MAX_HEALTH_LENGTH = 2000;
export const MAX_PRIVACY_NOTICE_LENGTH = 20_000;
export const MAX_LEGAL_PAGE_LENGTH = 50_000;
export const RETENTION_MIN_MONTHS = 1;
export const RETENTION_MAX_MONTHS = 120;

export const LEGAL_PAGE_KEYS = ["impressum", "datenschutz"] as const;
export type LegalPageKey = (typeof LEGAL_PAGE_KEYS)[number];
export const isLegalPageKey = (v: string): v is LegalPageKey => (LEGAL_PAGE_KEYS as readonly string[]).includes(v);
