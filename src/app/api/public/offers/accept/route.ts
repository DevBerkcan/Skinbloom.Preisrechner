import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { defer } from "@/lib/defer";
import { offerAcceptedMail } from "@/lib/leadMail";
import { leadPayload } from "@/lib/leads";
import { sendMail } from "@/lib/mail";
import { hashAcceptToken, isExpired, isTokenShape } from "@/lib/offers";
import { audit } from "@/lib/privacy";
import { PUBLIC_LIMITS, noStore, readJson, tooMany } from "@/lib/publicHttp";
import { clientIp, hit } from "@/lib/rateLimit";
import { deliverWebhook } from "@/lib/webhook";

export const dynamic = "force-dynamic";

const gone = (error: string, status: number) => NextResponse.json({ error }, { status, headers: noStore });

/** Annahme per Link: nur per POST (Link-Vorschauen und Virenscanner rufen nur GET auf). */
export async function POST(request: NextRequest) {
  const limit = await hit("accept", clientIp(request.headers), PUBLIC_LIMITS.acceptPerIp, 15 * 60);
  if (!limit.ok) return tooMany(limit);

  const body = await readJson(request, 2_000);
  const token = body && body !== "too-large" ? body.token : null;
  if (!isTokenShape(token)) return gone("Link ungültig", 404);

  const offer = await prisma.offer.findUnique({
    where: { acceptTokenHash: hashAcceptToken(token) },
    include: { tenant: true, lead: true, customer: { select: { firstName: true, lastName: true } } },
  });
  if (!offer || !offer.tenant.isActive) return gone("Link ungültig", 404);
  if (offer.acceptedAt) return NextResponse.json({ status: "already", acceptedAt: offer.acceptedAt.toISOString() }, { headers: noStore });
  if (isExpired(offer)) return gone("Dieses Angebot ist abgelaufen. Bitte fordern Sie ein neues an.", 410);

  const acceptedAt = new Date();
  // Nur das erste Annehmen zählt (auch bei gleichzeitigen Klicks).
  const { count } = await prisma.offer.updateMany({ where: { id: offer.id, acceptedAt: null }, data: { acceptedAt } });
  if (count === 0) return NextResponse.json({ status: "already" }, { headers: noStore });

  await audit({ action: "offer.accepted", tenantId: offer.tenantId, customerId: offer.customerId, details: { offerId: offer.id, leadId: offer.leadId } });
  const name = offer.customer ? `${offer.customer.firstName} ${offer.customer.lastName}`.trim() : (offer.lead?.name ?? "Kunde");
  const tenant = offer.tenant;
  await defer(async () => {
    const tasks: Promise<unknown>[] = [];
    if (tenant.contactEmail) {
      const m = offerAcceptedMail(tenant, name, { ...offer, acceptedAt });
      tasks.push(sendMail({ fromName: `Gentle Calc · ${tenant.name}`, to: tenant.contactEmail, ...m }));
    }
    tasks.push(
      deliverWebhook(tenant, "offer.accepted", {
        offerId: offer.id,
        acceptedAt: acceptedAt.toISOString(),
        totalCents: offer.totalCents,
        currency: offer.currency,
        customerId: offer.customerId,
        ...(offer.lead ? leadPayload(offer.lead, offer) : {}),
      })
    );
    await Promise.allSettled(tasks);
  });
  return NextResponse.json({ status: "accepted", acceptedAt: acceptedAt.toISOString() }, { headers: noStore });
}
