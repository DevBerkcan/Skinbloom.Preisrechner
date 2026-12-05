import { redirect } from "next/navigation";
import { getAuth, homePathFor } from "@/lib/authz";

// Alles unter /admin ist nur für Superadmins.
export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  if (!auth.isSuperAdmin) redirect(homePathFor(auth));

  return <>{children}</>;
}
