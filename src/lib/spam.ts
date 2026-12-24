/**
 * Spam-Schutz für öffentliche Formulare ohne Fremddienst:
 * - signiertes Formular-Token mit Zeitstempel (zu schnell abgeschickt = Bot, zu alt = neu laden)
 * - Honeypot-Feld, das Menschen nicht sehen
 * - Grenzen für Länge und Links
 * Dazu kommen die Rate-Limits in den Routen.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const MIN_FILL_MS = 3000;
export const MAX_FORM_AGE_MS = 24 * 3600 * 1000;
export const HONEYPOT_FIELD = "website";

const sign = (payload: string) =>
  createHmac("sha256", process.env.NEXTAUTH_SECRET ?? "").update(`form|${payload}`).digest("base64url");

export function issueFormToken(slug: string, now = Date.now()): string {
  return `${now}.${sign(`${slug}|${now}`)}`;
}

export type FormTokenCheck = "ok" | "invalid" | "too-fast" | "expired";

export function checkFormToken(slug: string, token: unknown, now = Date.now()): FormTokenCheck {
  if (typeof token !== "string") return "invalid";
  const [ts, mac] = token.split(".");
  const issued = Number(ts);
  if (!Number.isSafeInteger(issued) || !mac) return "invalid";
  const expected = Buffer.from(sign(`${slug}|${issued}`));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "invalid";
  if (now - issued < MIN_FILL_MS) return "too-fast";
  if (now - issued > MAX_FORM_AGE_MS) return "expired";
  return "ok";
}

export { EMAIL_PATTERN, cleanText, countLinks } from "@/lib/text";
