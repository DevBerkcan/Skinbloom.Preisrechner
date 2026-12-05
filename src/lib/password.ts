import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";

const scrypt = promisify(scryptCb) as (
  password: string,
  salt: Buffer,
  keylen: number
) => Promise<Buffer>;

const PREFIX = "scrypt";
const KEY_LENGTH = 64;

export const MIN_PASSWORD_LENGTH = 8;

/** Erzeugt einen Hash im Format `scrypt$<salt>$<hash>` (beides base64). */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, KEY_LENGTH);
  return `${PREFIX}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function isHashed(stored: string): boolean {
  return stored.startsWith(`${PREFIX}$`);
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Prüft ein Passwort gegen den gespeicherten Wert.
 * Alte Klartext-Passwörter werden noch akzeptiert, damit bestehende Logins
 * weiter funktionieren; sie werden beim nächsten Login gehasht (siehe auth.ts).
 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!isHashed(stored)) {
    return safeEqual(Buffer.from(password), Buffer.from(stored));
  }
  const [, saltB64, hashB64] = stored.split("$");
  if (!saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length);
  return safeEqual(actual, expected);
}

/** Vergleicht mit dem MASTER_PASSWORD aus den Umgebungsvariablen (falls gesetzt). */
export function isMasterPassword(password: string): boolean {
  const master = process.env.MASTER_PASSWORD;
  if (!master) return false;
  return safeEqual(Buffer.from(password), Buffer.from(master));
}
