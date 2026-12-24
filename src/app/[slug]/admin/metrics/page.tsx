import type { Metadata } from "next";
import MetricsView from "@/components/admin/MetricsView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Kennzahlen" };

export default async function MetricsPage({ params }: { params: Promise<{ slug: string }> }) {
  return <MetricsView slug={(await params).slug} />;
}
