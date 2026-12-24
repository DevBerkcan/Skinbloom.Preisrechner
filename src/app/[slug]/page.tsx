import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { canAccessTenant, getAuth, homePathFor } from "@/lib/authz";
import { pricingInclude, transformToGenderPricingData } from "@/lib/transformPricingData";
import Home from "@/components/homepage";
import { TenantThemeStyle } from "@/components/TenantThemeStyle";
import { activeFinancing } from "@/lib/financing";
import { vocabularyOf } from "@/lib/terms";
import { activeConditions } from "@/lib/calculatorData";
import { viewerOf } from "@/lib/viewer";

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const auth = await getAuth();
  const tenant = auth
    ? await prisma.tenant.findUnique({ where: { slug: (await params).slug }, select: { id: true, name: true } })
    : null;
  return { title: tenant && auth && canAccessTenant(auth, tenant.id) ? `Preisrechner · ${tenant.name}` : "Preisrechner" };
}

export default async function TenantPage({ params }: PageProps) {
  const auth = await getAuth();
  if (!auth) {
    redirect("/login");
  }

  const { slug } = await params;

  const tenant = await prisma.tenant.findUnique({
    where: { slug, isActive: true },
    include: {
services: {
  where: { isActive: true },
  orderBy: { sortOrder: "asc" },
  include: pricingInclude,
},
      financing: true,
    },
  });

  if (!tenant) {
    notFound();
  }
  if (!canAccessTenant(auth, tenant.id)) {
    redirect(homePathFor(auth));
  }

  const pricingData = transformToGenderPricingData(tenant.services);

  const tenantConfig = {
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
    healthFieldEnabled: tenant.healthFieldEnabled,
    hasPrivacyNotice: Boolean(tenant.privacyNotice),
    vocabulary: vocabularyOf(tenant),
    conditions: await activeConditions(tenant.id),
    viewer: viewerOf(auth, tenant),
    setupPending: !tenant.setupCompletedAt,
  };

  return (
    <>
      <TenantThemeStyle mainColor={tenant.mainColor} secondaryColor={tenant.secondaryColor} />
      <Home tenant={tenantConfig} pricingData={pricingData} />
    </>
  );
}
