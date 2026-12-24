import type { Metadata } from "next";
import LeadsManager from "@/components/admin/LeadsManager";
import { adminTenantConfig } from "@/lib/adminTenant";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Anfragen" };

export default async function LeadsPage({ params }: { params: Promise<{ slug: string }> }) {
  return <LeadsManager tenant={await adminTenantConfig((await params).slug)} />;
}
