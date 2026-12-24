import { NextResponse } from "next/server";
import type { LimitResult } from "@/lib/rateLimit";

export const tooMany = (r: LimitResult) =>
  NextResponse.json(
    { error: "Zu viele Anfragen. Bitte versuchen Sie es später erneut." },
    { status: 429, headers: { "Retry-After": String(r.retryAfterSec) } }
  );

export const notFoundJson = () => NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });

/** JSON-Body mit Größenlimit lesen; null bei ungültigem oder zu großem Body. */
export async function readJson(request: Request, maxBytes: number): Promise<Record<string, unknown> | null | "too-large"> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > maxBytes) return "too-large";
  const text = await request.text();
  if (text.length > maxBytes) return "too-large";
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const noStore = { "Cache-Control": "no-store" };

/** Rate-Limits öffentlicher Routen */
export const PUBLIC_LIMITS = {
  /** Preisberechnungen je IP und Minute */
  quotePerIp: 120,
  /** Anfragen je IP und Mandant in 15 Minuten */
  leadsPerIp: 5,
  /** Anfragen je Mandant und Stunde (schützt das Postfach des Betriebs) */
  leadsPerTenant: 100,
  /** Anfragen je E-Mail-Adresse und Mandant pro Tag (schützt Dritte vor Bestätigungs-Mails) */
  leadsPerEmail: 3,
  /** Annahme-Versuche je IP in 15 Minuten */
  acceptPerIp: 20,
} as const;
