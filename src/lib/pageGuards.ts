/** Seiten-Schutz für Verwaltungsseiten (Server-Komponenten / Layouts). */
import { notFound, redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { getAuth, homePathFor, isOwnerOf } from "@/lib/authz";

/** Nur Inhaber und Superadmins; Mitarbeiter landen im Rechner ihres Mandanten. */
export async function requireOwnerPage(slug: string) {
  const auth = await getAuth();
  if (!auth) redirect("/login");
  const tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (!tenant) notFound();
  if (!isOwnerOf(auth, tenant.id)) redirect(auth.tenantId === tenant.id ? `/${slug}` : homePathFor(auth));
  return { auth, tenant };
}
