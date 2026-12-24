import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuth, homePathFor } from "@/lib/authz";
import TwoFactorSetup from "@/components/account/TwoFactorSetup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Sicherheit" };

/** Zwei-Faktor-Anmeldung der Superadmins (Pflicht). */
export default async function SecurityPage() {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  if (!auth.isSuperAdmin) redirect(homePathFor(auth));
  return <TwoFactorSetup username={auth.username} pending={auth.twoFactorPending} />;
}
