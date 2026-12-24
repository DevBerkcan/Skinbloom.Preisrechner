import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuth, homePathFor } from "@/lib/authz";

export const metadata: Metadata = { title: "Verwaltung" };

// Alles unter /admin ist nur für Superadmins.
export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  if (!auth.isSuperAdmin || auth.twoFactorPending) redirect(homePathFor(auth));

  return <>{children}</>;
}
