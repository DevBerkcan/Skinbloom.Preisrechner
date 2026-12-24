/**
 * Zugänge: Einladung per E-Mail, Passwort-Reset, Rollen und Team-Regeln.
 * Links enthalten einen zufälligen Token; gespeichert wird nur dessen SHA-256.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Admin, Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/password";
import { brandedMail, escapeHtml, sendMail } from "@/lib/mail";
import { publicBaseUrl } from "@/lib/offers";

export const INVITE_VALID_DAYS = 7;
export const RESET_VALID_MINUTES = 60;
export const MAX_PASSWORD_LENGTH = 200;
const EMAIL_PATTERN = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export const FORGOT_RESPONSE =
  "Wenn es zu diesen Angaben einen Zugang mit hinterlegter E-Mail-Adresse gibt, ist ein Link unterwegs. Bitte auch den Spam-Ordner prüfen.";

export type TokenKind = "invite" | "reset";

export const hashToken = (token: string) => createHash("sha256").update(`auth-token|${token}`).digest("hex");
export const isAuthTokenShape = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token);

export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim().toLowerCase();
  return v.length <= 254 && EMAIL_PATTERN.test(v) ? v : null;
}

export function passwordError(password: unknown): string | null {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    return `Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen haben`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) return "Passwort ist zu lang";
  return null;
}

/** Unbenutzbares Passwort für eingeladene Zugänge (Hash eines nie bekannten Zufallswerts). */
export const unusablePassword = () => hashPassword(randomBytes(32).toString("base64"));

/** Neuer Einmal-Link; ältere offene Links derselben Art werden ungültig. */
export async function issueToken(db: Prisma.TransactionClient | typeof prisma, adminId: string, kind: TokenKind, now = new Date()) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt =
    kind === "invite"
      ? new Date(now.getTime() + INVITE_VALID_DAYS * 86_400_000)
      : new Date(now.getTime() + RESET_VALID_MINUTES * 60_000);
  await db.authToken.updateMany({ where: { adminId, kind, usedAt: null }, data: { usedAt: now } });
  await db.authToken.create({ data: { adminId, kind, tokenHash: hashToken(token), expiresAt } });
  return { token, expiresAt };
}

/** Gültiger, unbenutzter Link → Admin (mit Mandant). Sonst null. */
export async function findValidToken(token: string, now = new Date()) {
  if (!isAuthTokenShape(token)) return null;
  const row = await prisma.authToken.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { admin: { include: { tenant: { select: { name: true, isActive: true, mainColor: true } } } } },
  });
  if (!row || row.usedAt || row.expiresAt <= now) return null;
  if (row.admin.tenant && !row.admin.tenant.isActive) return null;
  return row;
}

/**
 * Setzt das Passwort über einen Link. Danach sind alle Links des Zugangs verbraucht und
 * alle bestehenden Sitzungen ungültig (sessionVersion + 1). Sperre durch Fehlversuche endet.
 */
export async function setPasswordWithToken(token: string, password: string, now = new Date()): Promise<{ ok: true; username: string } | { ok: false; error: string }> {
  const pwError = passwordError(password);
  if (pwError) return { ok: false, error: pwError };
  const row = await findValidToken(token, now);
  if (!row) return { ok: false, error: "Der Link ist ungültig oder abgelaufen. Bitte einen neuen anfordern." };
  const hashed = await hashPassword(password);
  // Atomar: nur wer den Token als Erster verbraucht, setzt das Passwort.
  const claimed = await prisma.authToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
  if (claimed.count !== 1) return { ok: false, error: "Der Link ist ungültig oder abgelaufen. Bitte einen neuen anfordern." };
  await prisma.$transaction([
    prisma.authToken.updateMany({ where: { adminId: row.adminId, usedAt: null }, data: { usedAt: now } }),
    prisma.admin.update({
      where: { id: row.adminId },
      data: { password: hashed, invitedAt: null, failedLogins: 0, lockedUntil: null, sessionVersion: { increment: 1 } },
    }),
  ]);
  return { ok: true, username: row.admin.username };
}

// --- E-Mails ---

type TenantBrand = { name: string; mainColor?: string | null; contactEmail?: string | null; contactPhone?: string | null; website?: string | null };
const PLATFORM: TenantBrand = { name: "Gentle Calc" };

function linkButton(url: string, label: string, color = "#059669") {
  return `<p style="margin: 24px 0;"><a href="${escapeHtml(url)}" style="background: ${color}; color: #fff; padding: 12px 20px; border-radius: 6px; text-decoration: none; display: inline-block;">${escapeHtml(label)}</a></p>
  <p style="font-size: 12px; color: #666;">Falls der Knopf nicht funktioniert, diese Adresse im Browser öffnen:<br>${escapeHtml(url)}</p>`;
}

export async function sendInviteMail(opts: { to: string; token: string; origin: string; tenant: TenantBrand | null; invitedBy: string; role: string }) {
  const url = `${publicBaseUrl(opts.origin)}/passwort/${opts.token}`;
  const brand = opts.tenant ?? PLATFORM;
  const roleText = opts.role === "staff" ? "Mitarbeiter" : opts.role === "owner" ? "Inhaber" : "Superadmin";
  const body = `<p>Hallo,</p>
    <p>${escapeHtml(opts.invitedBy)} hat Sie als <strong>${roleText}</strong> zu ${escapeHtml(brand.name)} bei Gentle Calc eingeladen.</p>
    <p>Bitte legen Sie über den folgenden Link Ihr Passwort fest. Der Link ist ${INVITE_VALID_DAYS} Tage gültig.</p>
    ${linkButton(url, "Passwort festlegen", brand.mainColor ?? undefined)}
    <p>Ihr Benutzername ist diese E-Mail-Adresse.</p>`;
  const result = await sendMail({ fromName: brand.name, to: opts.to, subject: `Einladung zu ${brand.name}`, html: brandedMail(brand, "Einladung", body) });
  return { ...result, url };
}

export async function sendResetMail(opts: { to: string; token: string; origin: string; tenant: TenantBrand | null }) {
  const url = `${publicBaseUrl(opts.origin)}/passwort/${opts.token}`;
  const brand = opts.tenant ?? PLATFORM;
  const body = `<p>Hallo,</p>
    <p>für Ihren Zugang wurde ein neues Passwort angefordert. Über den folgenden Link können Sie es festlegen. Der Link ist ${RESET_VALID_MINUTES} Minuten gültig und nur einmal verwendbar.</p>
    ${linkButton(url, "Neues Passwort festlegen", brand.mainColor ?? undefined)}
    <p>Falls Sie das nicht angefordert haben, können Sie diese E-Mail ignorieren – Ihr Passwort bleibt dann unverändert.</p>`;
  return sendMail({ fromName: "Gentle Calc", to: opts.to, subject: "Passwort zurücksetzen", html: brandedMail(brand, "Passwort zurücksetzen", body) });
}

/** Passwort-Reset anfordern. Antwortet nach außen immer gleich (kein Verraten von Zugängen). */
export async function requestPasswordReset(login: string, origin: string): Promise<void> {
  const value = login.trim();
  if (!value || value.length > 254) return;
  const email = normalizeEmail(value);
  const admin =
    (await prisma.admin.findFirst({ where: { username: value }, include: { tenant: true } })) ??
    (email ? await prisma.admin.findFirst({ where: { email }, include: { tenant: true } }) : null);
  if (!admin?.email) return;
  if (admin.tenant && !admin.tenant.isActive) return;
  // Offene Einladung: Reset-Link wäre gleichwertig – stattdessen neue Einladung über das Team.
  if (admin.invitedAt) return;
  const { token } = await issueToken(prisma, admin.id, "reset");
  await sendResetMail({ to: admin.email, token, origin, tenant: admin.tenant });
}

// --- Team ---

export const teamSelect = {
  id: true,
  username: true,
  email: true,
  role: true,
  invitedAt: true,
  lastLoginAt: true,
  tenantId: true,
  updateAt: true,
  totpEnabledAt: true,
} as const;

export type TeamMember = Pick<Admin, keyof typeof teamSelect>;

/** Wäre nach der Änderung kein Inhaber mit gesetztem Passwort mehr übrig? */
export async function wouldLeaveNoOwner(tenantId: string, changedAdminId: string): Promise<boolean> {
  const others = await prisma.admin.count({
    where: { tenantId, role: "owner", invitedAt: null, NOT: { id: changedAdminId } },
  });
  return others === 0;
}

/**
 * Lädt jemanden ein: legt den Zugang (Benutzername = E-Mail, unbenutzbares Passwort) an und
 * verschickt den Link. Ist kein Mailversand möglich, bekommt der Einladende den Link zum Weitergeben.
 */
export async function inviteMember(opts: {
  tenantId: string | null;
  email: string;
  role: "owner" | "staff";
  invitedBy: string;
  origin: string;
}): Promise<{ ok: true; member: TeamMember; mailSent: boolean; link?: string } | { ok: false; error: string; status: number }> {
  const taken = await prisma.admin.findFirst({ where: { OR: [{ email: opts.email }, { username: opts.email }] } });
  if (taken) return { ok: false, error: "Für diese E-Mail-Adresse gibt es bereits einen Zugang", status: 409 };
  const tenant = opts.tenantId ? await prisma.tenant.findUnique({ where: { id: opts.tenantId } }) : null;
  const password = await unusablePassword();
  const { member, token } = await prisma.$transaction(async (tx) => {
    const member = await tx.admin.create({
      data: { username: opts.email, email: opts.email, password, role: opts.role, tenantId: opts.tenantId, invitedAt: new Date() },
      select: teamSelect,
    });
    const { token } = await issueToken(tx, member.id, "invite");
    return { member, token };
  });
  const mail = await sendInviteMail({ to: opts.email, token, origin: opts.origin, tenant, invitedBy: opts.invitedBy, role: opts.tenantId ? opts.role : "superadmin" });
  return mail.ok ? { ok: true, member, mailSent: true } : { ok: true, member, mailSent: false, link: mail.url };
}

/** Neuer Einladungslink für einen noch nicht angenommenen Zugang. */
export async function resendInvite(adminId: string, invitedBy: string, origin: string) {
  const admin = await prisma.admin.findUnique({ where: { id: adminId }, include: { tenant: true } });
  if (!admin?.invitedAt || !admin.email) return { ok: false as const, error: "Keine offene Einladung", status: 400 };
  const { token } = await issueToken(prisma, admin.id, "invite");
  const mail = await sendInviteMail({ to: admin.email, token, origin, tenant: admin.tenant, invitedBy, role: admin.tenantId ? admin.role : "superadmin" });
  return mail.ok ? { ok: true as const, mailSent: true } : { ok: true as const, mailSent: false, link: mail.url };
}
