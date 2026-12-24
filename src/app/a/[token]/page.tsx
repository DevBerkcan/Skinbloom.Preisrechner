import type { Metadata } from "next";
import { notFound } from "next/navigation";
import prisma from "@/lib/prisma";
import AcceptOffer from "@/components/public/AcceptOffer";
import { TenantThemeStyle } from "@/components/TenantThemeStyle";
import { hashAcceptToken, isExpired, isTokenShape } from "@/lib/offers";
import type { QuoteLine, RecurringTotal } from "@/lib/quote";
import { vocabularyOf } from "@/lib/terms";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Ihr Angebot", robots: { index: false, follow: false } };

/** Angebot ansehen und annehmen – erreichbar nur mit dem Link aus der E-Mail. */
export default async function AcceptPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isTokenShape(token)) notFound();
  const offer = await prisma.offer.findUnique({
    where: { acceptTokenHash: hashAcceptToken(token) },
    include: {
      tenant: true,
      customer: { select: { firstName: true, lastName: true } },
      lead: { select: { name: true } },
    },
  });
  if (!offer || !offer.tenant.isActive) notFound();
  const t = offer.tenant;
  const recipientName = offer.customer ? `${offer.customer.firstName} ${offer.customer.lastName}`.trim() : (offer.lead?.name ?? "");

  return (
    <>
      <TenantThemeStyle mainColor={t.mainColor} secondaryColor={t.secondaryColor} />
      <AcceptOffer
        token={token}
        tenant={{
          slug: t.slug,
          name: t.name,
          logoUrl: t.logoUrl,
          mainColor: t.mainColor,
          contactEmail: t.contactEmail,
          contactPhone: t.contactPhone,
          website: t.website,
          hasPrivacyNotice: Boolean(t.privacyNotice),
          vocabulary: vocabularyOf(t),
        }}
        offer={{
          recipientName,
          gender: offer.gender ?? "",
          createdAt: offer.createdAt.toISOString(),
          validUntil: offer.validUntil?.toISOString() ?? null,
          acceptedAt: offer.acceptedAt?.toISOString() ?? null,
          expired: isExpired(offer),
          // Nur Anzeige-Felder der Zeilen (keine internen IDs)
          lines: (offer.lines as unknown as QuoteLine[]).map(({ serviceId: _id, category: _c, ...l }) => l),
          recurring: Array.isArray(offer.recurring) ? (offer.recurring as unknown as RecurringTotal[]) : [],
          priceFrom: offer.priceFrom,
          subtotalCents: offer.subtotalCents,
          discountBp: offer.discountBp,
          discountCents: offer.discountCents,
          totalCents: offer.totalCents,
        }}
      />
    </>
  );
}
