import { notFound } from "next/navigation";
import { findPublicTenant, priceModeOf, publicCatalog, toPublicTenant } from "@/lib/publicCalc";
import { issueFormToken } from "@/lib/spam";

/** Daten für /p/[slug] und /embed/[slug] – ausschließlich öffentliche Felder. */
export async function loadPublicCalculator(slug: string) {
  const tenant = await findPublicTenant(slug);
  if (!tenant) notFound();
  return {
    theme: { mainColor: tenant.mainColor, secondaryColor: tenant.secondaryColor },
    props: {
      tenant: toPublicTenant(tenant),
      catalog: await publicCatalog(tenant.id, priceModeOf(tenant)),
      formToken: issueFormToken(tenant.slug),
    },
  };
}
