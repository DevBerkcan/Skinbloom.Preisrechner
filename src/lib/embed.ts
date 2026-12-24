/**
 * Einbettung des Widgets nur auf freigegebenen Domains – durchgesetzt über
 * Content-Security-Policy frame-ancestors (der Browser blockiert fremde Seiten).
 */
export const MAX_EMBED_ORIGINS = 10;

/**
 * Normalisiert eine Eingabe wie "www.example.de" oder "https://www.example.de/pfad"
 * zu "https://www.example.de". Erlaubt "https://*.example.de" für Subdomains.
 * http nur für localhost (Entwicklung). Liefert null bei ungültiger Eingabe.
 */
export function normalizeOrigin(input: string): string | null {
  let value = input.trim().toLowerCase();
  if (!value) return null;
  if (!/^[a-z]+:\/\//.test(value)) value = `https://${value}`;
  const wildcard = /^https:\/\/\*\./.test(value);
  let url: URL;
  try {
    url = new URL(wildcard ? value.replace("*.", "wildcard-placeholder.") : value);
  } catch {
    return null;
  }
  if (url.username || url.password) return null;
  const host = url.hostname;
  const isLocal = host === "localhost" || host === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) return null;
  if (!isLocal && !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) return null;
  if (wildcard && host.split(".").length < 3) return null; // nicht "*.de"
  const origin = `${url.protocol}//${host}${url.port ? `:${url.port}` : ""}`;
  return wildcard ? origin.replace("wildcard-placeholder.", "*.") : origin;
}

export function parseOrigins(value: unknown): { ok: true; origins: string[] } | { ok: false; error: string } {
  const list = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[\s,]+/)
      : null;
  if (!list) return { ok: false, error: "Domains ungültig" };
  const origins: string[] = [];
  for (const raw of list) {
    if (typeof raw !== "string") return { ok: false, error: "Domains ungültig" };
    if (!raw.trim()) continue;
    const o = normalizeOrigin(raw);
    if (!o) return { ok: false, error: `Ungültige Domain: ${raw.trim().slice(0, 100)}` };
    if (!origins.includes(o)) origins.push(o);
  }
  if (origins.length > MAX_EMBED_ORIGINS) return { ok: false, error: `Höchstens ${MAX_EMBED_ORIGINS} Domains` };
  return { ok: true, origins };
}

/** Wert für frame-ancestors: ohne Freigabe 'none'. Nur geprüfte Origins landen im Header. */
export function frameAncestors(origins: string[]): string {
  const safe = origins.map(normalizeOrigin).filter((o): o is string => Boolean(o));
  return safe.length ? safe.join(" ") : "'none'";
}
