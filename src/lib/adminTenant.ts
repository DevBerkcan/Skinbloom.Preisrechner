import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { activeFinancing } from "@/lib/financing";
import type { TenantConfig } from "@/components/homepage";
import { vocabularyOf } from "@/lib/terms";
import { getAuth } from "@/lib/authz";
import { viewerOf } from "@/lib/viewer";

/** Mandanten-Konfiguration für Verwaltungsseiten (Zugriff prüft das Admin-Layout). */
export async function adminTenantConfig(slug: string): Promise<TenantConfig> {
  const [tenant, auth] = await Promise.all([prisma.tenant.findUnique({ where: { slug }, include: { financing: true } }), getAuth()]);
  if (!tenant) notFound();
  return {
    id: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
    logoUrl: tenant.logoUrl,
    mainColor: tenant.mainColor,
    secondaryColor: tenant.secondaryColor,
    contactEmail: tenant.contactEmail,
    contactPhone: tenant.contactPhone,
    website: tenant.website,
    financing: activeFinancing(tenant.financing),
    hasPrivacyNotice: Boolean(tenant.privacyNotice),
    vocabulary: vocabularyOf(tenant),
    ...(auth ? { viewer: viewerOf(auth, tenant) } : {}),
  };
}
