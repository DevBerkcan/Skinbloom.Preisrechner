import type { Metadata } from "next";
import { PlatformShell } from "@/components/platform/PlatformShell";
import TrashList from "@/components/platform/TrashList";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Papierkorb" };

export default function Page() {
  return (
    <PlatformShell title="Papierkorb">
      <TrashList />
    </PlatformShell>
  );
}
