import type { Metadata } from "next";
import TeamManager from "@/components/admin/TeamManager";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Team" };

export default async function TeamPage({ params }: { params: Promise<{ slug: string }> }) {
  return <TeamManager slug={(await params).slug} />;
}
