import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantAccess } from "@/lib/authz";
import { pricingInclude, transformToGenderPricingData } from "@/lib/transformPricingData";
import { activeFinancing } from "@/lib/financing";
import { vocabularyOf } from "@/lib/terms";
import { activeConditions } from "@/lib/calculatorData";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const guard = await requireTenantAccess(slug);
  if (!guard.ok) return guard.response;

  const tenant = await prisma.tenant.findUnique({
    where: { slug, isActive: true },
    include: {
      services: {
        where: { isActive: true },
        include: pricingInclude,
        orderBy: { sortOrder: "asc" },
      },
      financing: true,
    },
  });

  if (!tenant) {
    return NextResponse.json({ error: "Tenant nicht gefunden" }, { status: 404 });
  }

  const pricingData = transformToGenderPricingData(tenant.services);

  return NextResponse.json({
    tenant: {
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
    },
    pricingData,
  });
}
