import type { Metadata } from "next";
import PublicCalculator from "@/components/public/PublicCalculator";
import { TenantThemeStyle } from "@/components/TenantThemeStyle";
import { findPublicTenant } from "@/lib/publicCalc";
import { loadPublicCalculator } from "@/lib/publicPage";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tenant = await findPublicTenant((await params).slug);
  return tenant
    ? { title: `Preisrechner · ${tenant.name}`, description: `Preise berechnen und unverbindlich anfragen bei ${tenant.name}` }
    : { title: "Nicht gefunden" };
}

/** Öffentlicher Rechner ohne Login. */
export default async function PublicPage({ params }: Props) {
  const { theme, props } = await loadPublicCalculator((await params).slug);
  return (
    <>
      <TenantThemeStyle {...theme} />
      <PublicCalculator {...props} />
    </>
  );
}
