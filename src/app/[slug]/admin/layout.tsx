import { notFound, redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { canAccessTenant, getAuth, homePathFor } from "@/lib/authz";
import { TenantThemeStyle } from "@/components/TenantThemeStyle";

// Verwaltung eines Mandanten: nur dessen Admins und Superadmins.
export default async function TenantAdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const auth = await getAuth();
  if (!auth) redirect("/login");

  const { slug } = await params;
  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    select: { id: true, mainColor: true, secondaryColor: true },
  });
  if (!tenant) notFound();
  if (!canAccessTenant(auth, tenant.id)) redirect(homePathFor(auth));

  return (
    <>
      <TenantThemeStyle mainColor={tenant.mainColor} secondaryColor={tenant.secondaryColor} />
      {children}
    </>
  );
}
