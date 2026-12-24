import { requireOwnerPage } from "@/lib/pageGuards";

// Nur Inhaber und Superadmins (Mitarbeiter: Rechner, Kunden, Anfragen)
export default async function OwnerOnlyLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  await requireOwnerPage((await params).slug);
  return <>{children}</>;
}
