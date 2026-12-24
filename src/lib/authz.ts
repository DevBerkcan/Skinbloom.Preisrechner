import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import type { Tenant } from "@prisma/client";
import { authOptions } from "./auth";
import prisma from "./prisma";

export type Role = "superadmin" | "owner" | "staff";

export interface AuthContext {
  adminId: string;
  username: string;
  tenantId: string | null;
  tenantSlug: string | null;
  /** Superadmin = Admin ohne Mandanten-Zuordnung. */
  isSuperAdmin: boolean;
  role: Role;
  /** Superadmin ohne eingerichtete Zwei-Faktor-Anmeldung: darf nur die Einrichtung aufrufen. */
  twoFactorPending: boolean;
}

export const TWO_FACTOR_SETUP_PATH = "/konto/sicherheit";
export const isRole = (v: unknown): v is "owner" | "staff" => v === "owner" || v === "staff";

/**
 * Liefert den angemeldeten Admin – immer frisch aus der Datenbank, damit
 * gelöschte Admins, geänderte Zuordnungen und deaktivierte Mandanten sofort wirken.
 * Der Mandant kommt ausschließlich von hier (Session → DB), nie aus Slug, Body oder Query.
 */
export async function getAuth(): Promise<AuthContext | null> {
  const session = (await getServerSession(authOptions)) as unknown as { adminId?: string; sessionVersion?: number } | null;
  const adminId = session?.adminId;
  if (!adminId) return null;

  const admin = await prisma.admin.findUnique({
    where: { id: adminId },
    include: { tenant: { select: { slug: true, isActive: true } } },
  });
  if (!admin) return null;
  // Deaktivierter Mandant: auch bestehende Sitzungen verlieren sofort jeden Zugriff.
  if (admin.tenant && !admin.tenant.isActive) return null;
  // Passwort-Reset, Rollenwechsel, 2FA-Änderung: ältere Sitzungen gelten nicht mehr.
  // (Sitzungen von vor der Einführung haben keine Version = 0.)
  if ((session?.sessionVersion ?? 0) !== admin.sessionVersion) return null;
  // Eingeladen, Passwort noch nicht gesetzt: kein Zugang (Sitzung kann es eigentlich nicht geben).
  if (admin.invitedAt) return null;

  const isSuperAdmin = !admin.tenantId;
  return {
    adminId: admin.id,
    username: admin.username,
    tenantId: admin.tenantId,
    tenantSlug: admin.tenant?.slug ?? null,
    isSuperAdmin,
    role: isSuperAdmin ? "superadmin" : admin.role === "staff" ? "staff" : "owner",
    twoFactorPending: isSuperAdmin && !admin.totpEnabledAt,
  };
}

export function canAccessTenant(auth: AuthContext, tenantId: string | null): boolean {
  if (auth.twoFactorPending) return false;
  return auth.isSuperAdmin || (tenantId !== null && auth.tenantId === tenantId);
}

/** Inhaber des Mandanten oder Superadmin (Preise, Einstellungen, Team). */
export const isOwnerOf = (auth: AuthContext, tenantId: string | null) =>
  canAccessTenant(auth, tenantId) && (auth.isSuperAdmin || auth.role === "owner");

const unauthorized = () => NextResponse.json({ error: "Nicht autorisiert" }, { status: 401 });
export const forbidden = () => NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });
const ownerOnly = () => NextResponse.json({ error: "Nur für Inhaber" }, { status: 403 });
const twoFactorRequired = () =>
  NextResponse.json({ error: "Bitte zuerst die Zwei-Faktor-Anmeldung einrichten", code: "2FA_SETUP_REQUIRED" }, { status: 403 });

type Guarded<T> = { ok: true; value: T } | { ok: false; response: NextResponse };

/**
 * Für API-Routen: irgendein angemeldeter Admin.
 * Superadmins ohne 2FA nur mit `allowTwoFactorPending` (Einrichtung, Passwort ändern).
 */
export async function requireAuth(opts: { allowTwoFactorPending?: boolean } = {}): Promise<Guarded<AuthContext>> {
  const auth = await getAuth();
  if (!auth) return { ok: false, response: unauthorized() };
  if (auth.twoFactorPending && !opts.allowTwoFactorPending) return { ok: false, response: twoFactorRequired() };
  return { ok: true, value: auth };
}

/** Für API-Routen: nur Superadmins (mit eingerichteter 2FA). */
export async function requireSuperAdmin(): Promise<Guarded<AuthContext>> {
  const auth = await getAuth();
  if (!auth) return { ok: false, response: unauthorized() };
  if (!auth.isSuperAdmin) return { ok: false, response: forbidden() };
  if (auth.twoFactorPending) return { ok: false, response: twoFactorRequired() };
  return { ok: true, value: auth };
}

/** Für API-Routen: Superadmin oder Admin genau dieses Mandanten. */
export async function requireTenantAccess(
  slug: string
): Promise<Guarded<{ auth: AuthContext; tenant: Tenant }>> {
  const auth = await getAuth();
  if (!auth) return { ok: false, response: unauthorized() };

  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Tenant nicht gefunden" }, { status: 404 }),
    };
  }
  if (auth.twoFactorPending) return { ok: false, response: twoFactorRequired() };
  if (!canAccessTenant(auth, tenant.id)) return { ok: false, response: forbidden() };
  return { ok: true, value: { auth, tenant } };
}

/** Für API-Routen: Inhaber dieses Mandanten oder Superadmin. Mitarbeiter → 403. */
export async function requireTenantOwner(
  slug: string
): Promise<Guarded<{ auth: AuthContext; tenant: Tenant }>> {
  const guard = await requireTenantAccess(slug);
  if (!guard.ok) return guard;
  if (!isOwnerOf(guard.value.auth, guard.value.tenant.id)) return { ok: false, response: ownerOnly() };
  return guard;
}

/** Startseite nach dem Login: Superadmin → Mandantenübersicht, sonst eigener Rechner. */
export function homePathFor(auth: AuthContext): string {
  if (auth.twoFactorPending) return TWO_FACTOR_SETUP_PATH;
  if (auth.isSuperAdmin) return "/admin/tenants";
  return auth.tenantSlug ? `/${auth.tenantSlug}` : "/login";
}
