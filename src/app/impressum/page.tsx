import type { Metadata } from "next";
import { LegalDocument } from "@/components/LegalDocument";
import { legalPageContent } from "@/lib/legal";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Impressum" };

/** Öffentlich, ohne Login. Inhalt pflegt der Superadmin unter /admin/legal. */
export default async function Page() {
  return <LegalDocument title="Impressum" content={await legalPageContent("impressum")} />;
}
