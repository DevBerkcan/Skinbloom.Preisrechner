import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import type { Tenant } from "@prisma/client";
import { authOptions } from "./auth";
import prisma from "./prisma";

export interface AuthContext {
  adminId: string;
  username: string;
  tenantId: string | null;
  tenantSlug: string | null;
  /** Superadmin = Admin ohne Mandanten-Zuordnung. */
  isSuperAdmin: boolean;
}

/**
 * Liefert den angemeldeten Admin – immer frisch aus der Datenbank, damit
 * gelöschte Admins oder geänderte Zuordnungen sofort wirken.
 */
export async function getAuth(): Promise<AuthContext | null> {
  const session = await getServerSession(authOptions);
  const adminId = (session as unknown as { adminId?: string } | null)?.adminId;
  if (!adminId) return null;

  const admin = await prisma.admin.findUnique({
    where: { id: adminId },
    include: { tenant: { select: { slug: true } } },
  });
  if (!admin) return null;

  return {
    adminId: admin.id,
    username: admin.username,
    tenantId: admin.tenantId,
    tenantSlug: admin.tenant?.slug ?? null,
    isSuperAdmin: !admin.tenantId,
  };
}

export function canAccessTenant(auth: AuthContext, tenantId: string | null): boolean {
  return auth.isSuperAdmin || (tenantId !== null && auth.tenantId === tenantId);
}

const unauthorized = () => NextResponse.json({ error: "Nicht autorisiert" }, { status: 401 });
export const forbidden = () => NextResponse.json({ error: "Keine Berechtigung" }, { status: 403 });

type Guarded<T> = { ok: true; value: T } | { ok: false; response: NextResponse };

/** Für API-Routen: irgendein angemeldeter Admin. */
export async function requireAuth(): Promise<Guarded<AuthContext>> {
  const auth = await getAuth();
  return auth ? { ok: true, value: auth } : { ok: false, response: unauthorized() };
}

/** Für API-Routen: nur Superadmins. */
export async function requireSuperAdmin(): Promise<Guarded<AuthContext>> {
  const auth = await getAuth();
  if (!auth) return { ok: false, response: unauthorized() };
  if (!auth.isSuperAdmin) return { ok: false, response: forbidden() };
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
  if (!canAccessTenant(auth, tenant.id)) return { ok: false, response: forbidden() };
  return { ok: true, value: { auth, tenant } };
}

/** Startseite nach dem Login: Superadmin → Mandantenübersicht, sonst eigener Rechner. */
export function homePathFor(auth: AuthContext): string {
  if (auth.isSuperAdmin) return "/admin/tenants";
  return auth.tenantSlug ? `/${auth.tenantSlug}` : "/login";
}
