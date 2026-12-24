import type { Metadata } from "next";
import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import { LegalDocument } from "@/components/LegalDocument";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

async function load(slug: string) {
  return prisma.tenant.findUnique({
    where: { slug, isActive: true },
    select: { name: true, privacyNotice: true },
  });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tenant = await load((await params).slug);
  return { title: tenant ? `Datenschutzhinweis – ${tenant.name}` : "Nicht gefunden" };
}

/** Datenschutzhinweis des Mandanten für seine Kunden – öffentlich, ohne Login. */
export default async function TenantPrivacyPage({ params }: Props) {
  const tenant = await load((await params).slug);
  if (!tenant?.privacyNotice?.trim()) notFound();
  return <LegalDocument title="Datenschutzhinweis" owner={tenant.name} content={tenant.privacyNotice} />;
}
