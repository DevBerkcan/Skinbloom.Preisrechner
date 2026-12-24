import type { Metadata } from "next";
import { PlatformShell } from "@/components/platform/PlatformShell";
import DemoList from "@/components/platform/DemoList";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Demo-Mandanten" };

export default function Page() {
  return (
    <PlatformShell title="Demo-Mandanten">
      <DemoList />
    </PlatformShell>
  );
}
