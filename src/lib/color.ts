// Farb-Hilfen, damit Mandantenfarben auch im Darkmode lesbar bleiben.

type RGB = [number, number, number];

/** Hintergrund des Darkmodes (Tailwind gray-900, siehe globals.css). */
const DARK_BACKGROUND: RGB = [17, 24, 39];
/** WCAG-AA-Kontrast für normalen Text. */
const MIN_CONTRAST = 4.5;

function parseHex(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
}

function toHex(rgb: RGB): string {
  return "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
}

function luminance([r, g, b]: RGB): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: RGB, b: RGB): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/**
 * Hellt eine Farbe schrittweise mit Weiß auf, bis sie auf dem dunklen
 * Hintergrund gut lesbar ist. Bereits helle Farben bleiben unverändert.
 */
export function darkModeVariant(hex: string): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  for (let mix = 0; mix <= 1; mix += 0.05) {
    const candidate = rgb.map((v) => v + (255 - v) * mix) as RGB;
    if (contrast(candidate, DARK_BACKGROUND) >= MIN_CONTRAST) return toHex(candidate);
  }
  return "#ffffff";
}

/** Kontrast von weißer Schrift auf der Farbe (Knöpfe in Mandantenfarbe). null = ungültige Farbe. */
export function whiteTextContrast(hex: string): number | null {
  const rgb = parseHex(hex);
  return rgb ? contrast(rgb, [255, 255, 255]) : null;
}
