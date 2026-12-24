import type { Metadata } from "next";
import OnlineSettings from "@/components/admin/OnlineSettings";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Online-Rechner" };

export default async function OnlinePage({ params }: { params: Promise<{ slug: string }> }) {
  return <OnlineSettings slug={(await params).slug} />;
}
