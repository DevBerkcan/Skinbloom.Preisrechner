/** Prüfungen für Mandanten-Stammdaten (Slug, Logo, Farben). */

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Pfade, die von der App selbst belegt sind und nicht als Mandanten-Slug dienen dürfen.
export const RESERVED_SLUGS = new Set(["admin", "api", "login", "brand", "assets", "_next", "favicon.ico", "impressum", "datenschutz", "p", "a", "embed", "widget.js", "konto", "passwort", "passwort-vergessen"]);

export function validateSlug(slug: unknown): string | null {
  if (typeof slug !== "string" || !SLUG_PATTERN.test(slug)) {
    return "Slug darf nur Kleinbuchstaben, Ziffern und Bindestriche enthalten";
  }
  if (RESERVED_SLUGS.has(slug)) return "Dieser Slug ist reserviert";
  if (slug.startsWith("demo-")) return "Slugs mit demo- sind für Demo-Mandanten reserviert";
  return null;
}

const MAX_LOGO_LENGTH = 1_000_000; // ~750 KB Bild als data:-URL

export function validateLogo(logoUrl: unknown): string | null {
  if (logoUrl === undefined || logoUrl === null || logoUrl === "") return null;
  if (typeof logoUrl !== "string") return "Ungültiges Logo";
  if (logoUrl.length > MAX_LOGO_LENGTH) return "Logo ist zu groß";
  if (!/^(data:image\/(png|jpeg|webp|svg\+xml);base64,|https:\/\/|\/)/.test(logoUrl)) {
    return "Logo muss ein hochgeladenes Bild oder eine https-Adresse sein";
  }
  return null;
}

export const isHexColor = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
