import type { Metadata } from "next";
import SetupWizard from "@/components/admin/SetupWizard";
import { TEMPLATES } from "@/lib/templates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Einrichtung" };

export default async function SetupPage({ params }: { params: Promise<{ slug: string }> }) {
  const industries = TEMPLATES.map((t) => ({ id: t.id, label: t.label, description: t.description }));
  return <SetupWizard slug={(await params).slug} industries={industries} />;
}
