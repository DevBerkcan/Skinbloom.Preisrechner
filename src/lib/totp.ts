/**
 * Zwei-Faktor-Anmeldung per TOTP (RFC 6238, SHA-1, 6 Stellen, 30 s) – ohne zusätzliche Abhängigkeit.
 * Das Geheimnis liegt verschlüsselt (AES-256-GCM) in der Datenbank; Wiederherstellungscodes nur als Hash.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const STEP_SECONDS = 30;
const DIGITS = 6;
/** Erlaubte Abweichung in Zeitschritten (Uhrzeit des Telefons) */
const WINDOW = 1;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("Ungültiges Base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

export const timeStep = (nowMs = Date.now()) => Math.floor(nowMs / 1000 / STEP_SECONDS);

/** HOTP-Wert für einen Zeitschritt (RFC 4226, dynamische Kürzung). */
export function totpAt(secretBase32: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32Decode(secretBase32)).update(counter).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const code = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(code).padStart(DIGITS, "0");
}

/**
 * Prüft einen Code. Liefert den Zeitschritt des Treffers oder null.
 * Codes aus einem Schritt ≤ lastStep werden abgelehnt (kein zweites Mal verwendbar).
 */
export function verifyTotp(secretBase32: string, code: string, lastStep: number | null, nowMs = Date.now()): number | null {
  const given = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(given)) return null;
  const now = timeStep(nowMs);
  for (let d = -WINDOW; d <= WINDOW; d++) {
    const step = now + d;
    if (lastStep !== null && step <= lastStep) continue;
    const expected = totpAt(secretBase32, step);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(given))) return step;
  }
  return null;
}

/** otpauth-Link für Authenticator-Apps (manuell oder per Link auf dem Telefon). */
export function otpauthUri(secretBase32: string, account: string, issuer = "Gentle Calc"): string {
  const label = encodeURIComponent(`${issuer}:${account}`);
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
}

// --- Verschlüsselung des Geheimnisses ---

function key(): Buffer {
  const material = process.env.TOTP_ENCRYPTION_KEY || process.env.NEXTAUTH_SECRET;
  if (!material) throw new Error("TOTP_ENCRYPTION_KEY oder NEXTAUTH_SECRET fehlt");
  return createHash("sha256").update(`gentle-calc-totp|${material}`).digest();
}

export function encryptSecret(secretBase32: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(secretBase32, "utf8"), cipher.final()]);
  return `v1.${iv.toString("base64")}.${cipher.getAuthTag().toString("base64")}.${enc.toString("base64")}`;
}

export function decryptSecret(stored: string): string | null {
  const [v, iv, tag, enc] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !enc) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(enc, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// --- Wiederherstellungscodes ---

export const RECOVERY_CODE_COUNT = 10;

const hashRecovery = (code: string) => createHash("sha256").update(`recovery|${normalizeRecovery(code)}`).digest("hex");
const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Zehn Codes der Form xxxx-xxxx-xxxx (je 60 Bit Zufall). Klartext nur einmal anzeigen. */
export function newRecoveryCodes(): { plain: string[]; hashes: string[] } {
  const plain = Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const raw = base32Encode(randomBytes(8)).toLowerCase().slice(0, 12);
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  });
  return { plain, hashes: plain.map(hashRecovery) };
}

export const looksLikeRecoveryCode = (code: string) => normalizeRecovery(code).length === 12 && /[a-z]/.test(normalizeRecovery(code));

/** Liefert die verbleibenden Hashes, wenn der Code gültig war, sonst null. */
export function consumeRecoveryCode(hashes: string[], code: string): string[] | null {
  const h = hashRecovery(code);
  return hashes.includes(h) ? hashes.filter((x) => x !== h) : null;
}
