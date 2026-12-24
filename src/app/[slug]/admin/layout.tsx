import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { canAccessTenant, getAuth, homePathFor } from "@/lib/authz";
import { TenantThemeStyle } from "@/components/TenantThemeStyle";

/** Titel nur mit Namen, wenn der Nutzer den Mandanten sehen darf (keine Namen an Fremde verraten). */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const auth = await getAuth();
  const tenant = auth ? await prisma.tenant.findUnique({ where: { slug: (await params).slug }, select: { id: true, name: true } }) : null;
  return { title: tenant && auth && canAccessTenant(auth, tenant.id) ? `Verwaltung · ${tenant.name}` : "Verwaltung" };
}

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
