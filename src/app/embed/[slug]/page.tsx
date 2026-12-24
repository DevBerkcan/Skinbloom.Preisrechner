import type { Metadata } from "next";
import PublicCalculator from "@/components/public/PublicCalculator";
import { TenantThemeStyle } from "@/components/TenantThemeStyle";
import { loadPublicCalculator } from "@/lib/publicPage";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Preisrechner", robots: { index: false } };

/**
 * Widget-Inhalt für das iframe aus /widget.js. Einbetten dürfen nur die freigegebenen
 * Domains des Mandanten (frame-ancestors, gesetzt in src/middleware.ts).
 */
export default async function EmbedPage({ params }: { params: Promise<{ slug: string }> }) {
  const { theme, props } = await loadPublicCalculator((await params).slug);
  return (
    <>
      <TenantThemeStyle {...theme} />
      <PublicCalculator {...props} embedded />
    </>
  );
}
