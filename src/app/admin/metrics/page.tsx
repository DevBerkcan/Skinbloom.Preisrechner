import type { Metadata } from "next";
import { PlatformShell } from "@/components/platform/PlatformShell";
import PlatformMetrics from "@/components/platform/PlatformMetrics";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Kennzahlen" };

export default function Page() {
  return (
    <PlatformShell title="Kennzahlen">
      <PlatformMetrics />
    </PlatformShell>
  );
}
