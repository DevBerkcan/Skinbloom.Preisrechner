import { NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { hashPassword } from "@/lib/password";
import { encryptSecret } from "@/lib/totp";

/** Fester TOTP-Schlüssel für Test-Superadmins */
export const TEST_TOTP_SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
export const superAdminTwoFactor = () => ({ totpSecret: encryptSecret(TEST_TOTP_SECRET), totpEnabledAt: new Date() });

export const PASSWORD = "pw-12345678";
const BASE = "http://localhost";

export function req(path: string, init?: { method?: string; json?: unknown; form?: FormData }) {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (init?.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init?.form) {
    body = init.form;
  }
  return new NextRequest(BASE + path, { method: init?.method ?? "GET", headers, body });
}

export const slugParams = (slug: string) => ({ params: Promise.resolve({ slug }) });
export const idParams = (id: string) => ({ params: Promise.resolve({ id }) });

/**
 * Führt eine Server-Komponente aus und liefert das Redirect-Ziel
 * ("404" bei notFound, null wenn die Seite normal gerendert wird).
 */
export async function navigationOutcome(render: () => unknown): Promise<string | null> {
  try {
    await render();
    return null;
  } catch (error) {
    const digest = (error as { digest?: string }).digest ?? "";
    if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2];
    if (digest.startsWith("NEXT_HTTP_ERROR_FALLBACK;404")) return "404";
    throw error;
  }
}

export type Fixture = Awaited<ReturnType<typeof seed>>;

/** Leert die Test-Datenbank und legt drei Mandanten (C deaktiviert) mit Daten an. */
export async function seed() {
  await prisma.$transaction([
    prisma.auditLog.deleteMany(),
    prisma.rateLimit.deleteMany(),
    prisma.legalPage.deleteMany(),
    prisma.customer.deleteMany(),
    prisma.tenantService.deleteMany(),
    prisma.tenantServiceType.deleteMany(),
    prisma.authToken.deleteMany(),
    prisma.admin.deleteMany(),
    prisma.tenant.deleteMany(),
  ]);

  const password = await hashPassword(PASSWORD);

  async function tenant(slug: string, isActive: boolean) {
    const t = await prisma.tenant.create({ data: { slug, name: slug.toUpperCase(), isActive } });
    const type = await prisma.tenantServiceType.create({ data: { tenantId: t.id, name: `Typ ${slug}` } });
    const service = await prisma.tenantService.create({
      data: { tenantId: t.id, serviceTypeId: type.id, gender: "Frau", name: `Leistung ${slug}`, priceSingle: 100 },
    });
    const customer = await prisma.customer.create({
      data: { tenantId: t.id, firstName: "Kunde", lastName: slug },
    });
    const admin = await prisma.admin.create({ data: { username: `admin-${slug}`, password, tenantId: t.id } });
    return { tenant: t, type, service, customer, admin };
  }

  const a = await tenant("alpha", true);
  const b = await tenant("beta", true);
  const c = await tenant("gamma", false);
  // Superadmins brauchen eingerichtete 2FA (Geheimnis: TEST_TOTP_SECRET)
  const superAdmin = await prisma.admin.create({ data: { username: "super", password, ...superAdminTwoFactor() } });
  return { a, b, c, superAdmin };
}
