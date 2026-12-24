/** Phase 5 (ohne DB): TOTP, Verschlüsselung, Wiederherstellungscodes, Tarife, Höchstrabatt, Bestätigung per Name. */
import { describe, expect, it } from "vitest";
import {
  base32Decode,
  base32Encode,
  decryptSecret,
  encryptSecret,
  newRecoveryCodes,
  newTotpSecret,
  otpauthUri,
  totpAt,
  consumeRecoveryCode,
  verifyTotp,
} from "@/lib/totp";
import { loadPlans, parsePlan } from "@/lib/plans";
import { DEFAULT_PLANS } from "@/config/plans";
import { discountLimitText, isValidDiscountLimit, maxDiscountOf } from "@/lib/discountLimit";
import { confirmsName } from "@/lib/tenantLifecycle";
import { hashToken, isAuthTokenShape, normalizeEmail, passwordError } from "@/lib/accounts";
import { validateSlug } from "@/lib/tenantValidation";
import { whiteTextContrast } from "@/lib/color";

describe("TOTP (RFC 6238)", () => {
  // RFC-6238-Testvektoren (SHA-1, Geheimnis "12345678901234567890"), letzte 6 Stellen
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
  ])("t=%i → %s", (t, code) => {
    expect(totpAt(secret, Math.floor(t / 30))).toBe(code);
  });

  it("Base32 hin und zurück, Leerzeichen und Kleinbuchstaben egal", () => {
    const buf = Buffer.from("Gentle Calc 2FA!");
    const enc = base32Encode(buf);
    expect(base32Decode(enc.toLowerCase().replace(/(.{4})/g, "$1 "))).toEqual(buf);
    expect(() => base32Decode("1!")).toThrow();
    expect(newTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  it("akzeptiert ±1 Zeitschritt, lehnt Wiederverwendung und Unsinn ab", () => {
    const now = 1_800_000_000_000;
    const step = Math.floor(now / 30_000);
    const s = newTotpSecret();
    expect(verifyTotp(s, totpAt(s, step), null, now)).toBe(step);
    expect(verifyTotp(s, totpAt(s, step - 1), null, now)).toBe(step - 1);
    expect(verifyTotp(s, totpAt(s, step + 1), null, now)).toBe(step + 1);
    expect(verifyTotp(s, totpAt(s, step - 2), null, now)).toBeNull();
    // gleicher Code ein zweites Mal (lastStep = step) → abgelehnt
    expect(verifyTotp(s, totpAt(s, step), step, now)).toBeNull();
    expect(verifyTotp(s, "12345", null, now)).toBeNull();
    expect(verifyTotp(s, "abcdef", null, now)).toBeNull();
    expect(verifyTotp(s, `${totpAt(s, step).slice(0, 3)} ${totpAt(s, step).slice(3)}`, null, now)).toBe(step);
  });

  it("otpauth-Link enthält Konto, Aussteller und Parameter", () => {
    expect(otpauthUri("ABC", "super admin")).toBe("otpauth://totp/Gentle%20Calc%3Asuper%20admin?secret=ABC&issuer=Gentle%20Calc&algorithm=SHA1&digits=6&period=30");
  });

  it("Geheimnis liegt verschlüsselt; Manipulation wird erkannt", () => {
    const s = newTotpSecret();
    const enc = encryptSecret(s);
    expect(enc).not.toContain(s);
    expect(encryptSecret(s)).not.toBe(enc); // zufälliger IV
    expect(decryptSecret(enc)).toBe(s);
    const parts = enc.split(".");
    parts[3] = Buffer.from("x".repeat(32)).toString("base64");
    expect(decryptSecret(parts.join("."))).toBeNull();
    expect(decryptSecret("unsinn")).toBeNull();
  });

  it("Wiederherstellungscodes: 10 Stück, nur Hashes, jeder genau einmal", () => {
    const { plain, hashes } = newRecoveryCodes();
    expect(plain).toHaveLength(10);
    expect(new Set(plain).size).toBe(10);
    for (const c of plain) expect(c).toMatch(/^[a-z2-7]{4}-[a-z2-7]{4}-[a-z2-7]{4}$/);
    expect(hashes.join()).not.toContain(plain[0]);
    const left = consumeRecoveryCode(hashes, plain[3].toUpperCase().replace(/-/g, " "))!;
    expect(left).toHaveLength(9);
    expect(consumeRecoveryCode(left, plain[3])).toBeNull();
    expect(consumeRecoveryCode(hashes, "aaaa-bbbb-cccc")).toBeNull();
  });
});

describe("Tarife als Konfiguration", () => {
  it("ohne PLANS_JSON nur 'standard' ohne Preis und ohne Limits (ENTSCHEIDUNG offen)", () => {
    expect(loadPlans(undefined)).toEqual(DEFAULT_PLANS);
    expect(DEFAULT_PLANS.standard).toEqual({
      label: "Standard",
      monthlyPriceCents: null,
      limits: { services: null, team: null, publicCalculator: true, webhook: true },
    });
  });

  it("PLANS_JSON ergänzt Tarife; fehlende Limits = Standard; Ungültiges wird ignoriert", () => {
    const plans = loadPlans(
      JSON.stringify({
        start: { label: "Start", monthlyPriceCents: 2900, limits: { services: 20, team: 2, publicCalculator: false } },
        kaputt: { label: "", limits: {} },
        "Böse Schlüssel": { label: "X" },
        negativ: { label: "N", limits: { team: -1 } },
      })
    );
    expect(Object.keys(plans).sort()).toEqual(["standard", "start"]);
    expect(plans.start.limits).toEqual({ services: 20, team: 2, publicCalculator: false, webhook: true });
    expect(loadPlans("{kein json")).toEqual(DEFAULT_PLANS);
    expect(parsePlan({ label: "A", monthlyPriceCents: 9.5 })).toBeNull();
  });
});

describe("Höchstrabatt je Rolle", () => {
  const tenant = { maxDiscountStaff: 10, maxDiscountOwner: 25 };
  it("Superadmin ohne Grenze, Inhaber und Mitarbeiter mit eigener Grenze, leer = 100", () => {
    expect(maxDiscountOf({ isSuperAdmin: true, role: "superadmin" }, tenant)).toBe(100);
    expect(maxDiscountOf({ isSuperAdmin: false, role: "owner" }, tenant)).toBe(25);
    expect(maxDiscountOf({ isSuperAdmin: false, role: "staff" }, tenant)).toBe(10);
    expect(maxDiscountOf({ isSuperAdmin: false, role: "staff" }, { maxDiscountStaff: null, maxDiscountOwner: null })).toBe(100);
  });
  it("Text nur bei Überschreitung", () => {
    expect(discountLimitText(10, 10)).toBeNull();
    expect(discountLimitText(10.5, 10)).toBe("Ihr Höchstrabatt beträgt 10 %");
    expect(discountLimitText(12.5, 12.25)).toBe("Ihr Höchstrabatt beträgt 12,25 %");
  });
  it("gültige Grenzen: 0–100 in Hundertsteln oder null", () => {
    for (const v of [null, 0, 12.5, 100]) expect(isValidDiscountLimit(v)).toBe(true);
    for (const v of [-1, 100.5, 1.234, "10", NaN]) expect(isValidDiscountLimit(v)).toBe(false);
  });
});

describe("Konten und Mandanten", () => {
  it("Löschen nur mit exakt eingetipptem Namen", () => {
    expect(confirmsName("Skin Bloom", "Skin Bloom")).toBe(true);
    expect(confirmsName("  Skin Bloom ", "Skin Bloom")).toBe(true);
    expect(confirmsName("skin bloom", "Skin Bloom")).toBe(false);
    expect(confirmsName(undefined, "Skin Bloom")).toBe(false);
  });
  it("E-Mail normalisiert, Passwortregeln, Token-Form", () => {
    expect(normalizeEmail("  Anna@Example.DE ")).toBe("anna@example.de");
    expect(normalizeEmail("kein-at")).toBeNull();
    expect(normalizeEmail('a"b@c.de')).toBeNull();
    expect(passwordError("kurz")).toMatch(/mindestens/);
    expect(passwordError("x".repeat(201))).toMatch(/zu lang/);
    expect(passwordError("lang-genug")).toBeNull();
    expect(isAuthTokenShape("A".repeat(43))).toBe(true);
    expect(isAuthTokenShape("A".repeat(42))).toBe(false);
    expect(hashToken("x")).not.toBe(hashToken("y"));
  });
  it("Slugs: neue Seiten und demo- sind reserviert", () => {
    for (const s of ["konto", "passwort", "passwort-vergessen", "demo-auto"]) expect(validateSlug(s)).not.toBeNull();
    expect(validateSlug("salon-demo")).toBeNull();
  });
  it("Kontrastprüfung im Assistenten", () => {
    expect(whiteTextContrast("#ffffff")).toBeCloseTo(1);
    expect(whiteTextContrast("#000000")).toBeCloseTo(21);
    expect(whiteTextContrast("nope")).toBeNull();
  });
});
