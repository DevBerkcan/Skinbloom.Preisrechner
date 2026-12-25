import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import { verifyPassword } from "@/lib/password";
import { decryptSecret, encryptSecret, newRecoveryCodes, newTotpSecret, otpauthUri, verifyTotp } from "@/lib/totp";
import { clientIp, hit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Status der Zwei-Faktor-Anmeldung des angemeldeten Zugangs (nur Superadmins). */
export async function GET() {
  const guard = await requireAuth({ allowTwoFactorPending: true });
  if (!guard.ok) return guard.response;
  if (!guard.value.isSuperAdmin) return bad("Zwei-Faktor-Anmeldung gibt es für Superadmins", 403);
  const admin = await prisma.admin.findUniqueOrThrow({ where: { id: guard.value.adminId } });
  return NextResponse.json({
    enabled: Boolean(admin.totpEnabledAt),
    enabledAt: admin.totpEnabledAt,
    recoveryCodesLeft: admin.recoveryCodes.length,
    required: true,
  });
}

/**
 * { action: "start" } → neues Geheimnis (noch nicht aktiv), Antwort mit Schlüssel und otpauth-Link
 * { action: "confirm", code } → aktivieren, Antwort mit Wiederherstellungscodes (einmalig sichtbar)
 * { action: "recovery-codes", password, code } → neue Wiederherstellungscodes
 * { action: "reset", password, code } → neues Gerät: 2FA neu einrichten (danach wieder Pflicht)
 */
export async function POST(request: NextRequest) {
  const guard = await requireAuth({ allowTwoFactorPending: true });
  if (!guard.ok) return guard.response;
  const auth = guard.value;
  if (!auth.isSuperAdmin) return bad("Zwei-Faktor-Anmeldung gibt es für Superadmins", 403);
  const limit = await hit("2fa-manage", `${auth.adminId}|${clientIp(request.headers)}`, 20, 900);
  if (!limit.ok) return bad("Zu viele Versuche. Bitte später erneut versuchen.", 429);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const admin = await prisma.admin.findUniqueOrThrow({ where: { id: auth.adminId } });
  const code = typeof body?.code === "string" ? body.code : "";

  if (body?.action === "start") {
    if (admin.totpEnabledAt) return bad("Zwei-Faktor-Anmeldung ist bereits eingerichtet", 409);
    const secret = newTotpSecret();
    await prisma.admin.update({ where: { id: admin.id }, data: { totpSecret: encryptSecret(secret), totpLastStep: null } });
    const uri = otpauthUri(secret, admin.username);
    // QR-Code auf dem Server erzeugen: Der Schlüssel geht an keinen fremden Dienst.
    const svg = await QRCode.toString(uri, { type: "svg", errorCorrectionLevel: "M", margin: 2 });
    const qr = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
    return NextResponse.json({ secret, uri, qr }, { headers: { "Cache-Control": "no-store" } });
  }

  if (body?.action === "confirm") {
    if (admin.totpEnabledAt) return bad("Zwei-Faktor-Anmeldung ist bereits eingerichtet", 409);
    const secret = admin.totpSecret ? decryptSecret(admin.totpSecret) : null;
    if (!secret) return bad("Bitte die Einrichtung neu starten");
    const step = verifyTotp(secret, code, null);
    if (step === null) return bad("Der Code stimmt nicht. Uhrzeit des Telefons prüfen und den aktuellen Code eingeben.");
    const recovery = newRecoveryCodes();
    await prisma.admin.update({
      where: { id: admin.id },
      data: { totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: recovery.hashes },
    });
    return NextResponse.json({ enabled: true, recoveryCodes: recovery.plain });
  }

  if (body?.action === "recovery-codes" || body?.action === "reset") {
    if (!admin.totpEnabledAt || !admin.totpSecret) return bad("Zwei-Faktor-Anmeldung ist nicht eingerichtet", 409);
    const passwordOk = typeof body.password === "string" && (await verifyPassword(body.password, admin.password));
    const secret = decryptSecret(admin.totpSecret);
    const step = secret ? verifyTotp(secret, code, admin.totpLastStep) : null;
    if (!passwordOk || step === null) return bad("Passwort oder Code ist falsch", 401);
    if (body.action === "recovery-codes") {
      const recovery = newRecoveryCodes();
      await prisma.admin.update({ where: { id: admin.id }, data: { recoveryCodes: recovery.hashes, totpLastStep: step } });
      return NextResponse.json({ recoveryCodes: recovery.plain });
    }
    // Zurücksetzen: alte Sitzungen enden, beim nächsten Login wird neu eingerichtet
    await prisma.admin.update({
      where: { id: admin.id },
      data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [], sessionVersion: { increment: 1 } },
    });
    return NextResponse.json({ enabled: false, signedOut: true });
  }

  return bad("Unbekannte Aktion");
}
