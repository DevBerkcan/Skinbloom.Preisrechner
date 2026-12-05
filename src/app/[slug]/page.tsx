import { redirect, notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { canAccessTenant, getAuth, homePathFor } from "@/lib/authz";
import { transformToGenderPricingData } from "@/lib/transformPricingData";
import Home from "@/components/homepage";
import { TenantThemeStyle } from "@/components/TenantThemeStyle";

interface PageProps {
  params: Promise<{ slug: string }>;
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
  include: {
    serviceType: true,
  },
},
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
  };

  return (
    <>
      <TenantThemeStyle mainColor={tenant.mainColor} secondaryColor={tenant.secondaryColor} />
      <Home tenant={tenantConfig} pricingData={pricingData} />
    </>
  );
}
