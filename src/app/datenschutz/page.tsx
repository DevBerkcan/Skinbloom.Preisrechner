import type { Metadata } from "next";
import { LegalDocument } from "@/components/LegalDocument";
import { legalPageContent } from "@/lib/legal";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Datenschutzerklärung" };

/** Öffentlich, ohne Login. Inhalt pflegt der Superadmin unter /admin/legal. */
export default async function Page() {
  return <LegalDocument title="Datenschutzerklärung" content={await legalPageContent("datenschutz")} />;
}
