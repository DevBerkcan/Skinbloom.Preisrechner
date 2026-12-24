import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireLeadAccess } from "@/lib/leadAccess";
import { offerData, quantitiesOf, quoteSelection, toOfferDto } from "@/lib/offers";
import type { QuoteLine } from "@/lib/quote";
import { checkDiscount } from "@/lib/discountLimit";

export const dynamic = "force-dynamic";

/**
 * Neues Angebot zu einer Anfrage mit den aktuellen Preisen (z. B. wenn das alte abgelaufen ist).
 * Auswahl: übergebene serviceIds oder die des letzten Angebots. Rabatt optional (Beratungsmodus).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireLeadAccess((await params).id);
  if (!guard.ok) return guard.response;
  const { auth, lead } = guard.value;
  const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;

  const previous = lead.offers[0];
  const serviceIds = body.serviceIds ?? (previous ? (previous.lines as unknown as QuoteLine[]).map((l) => l.serviceId) : []);
  if (!Array.isArray(serviceIds) || serviceIds.length === 0) {
    return NextResponse.json({ error: "Keine Leistungen ausgewählt" }, { status: 400 });
  }
  const quantities =
    body.serviceIds !== undefined ? body.quantities : previous ? quantitiesOf(previous.lines as unknown as QuoteLine[]) : undefined;
  const discountError = await checkDiscount(auth, lead.tenantId, body.discountPercent);
  if (discountError) return NextResponse.json({ error: discountError }, { status: 403 });
  const q = await quoteSelection(lead.tenantId, serviceIds, body.discountPercent ?? 0, { quantities });
  if (!q.ok) return NextResponse.json({ error: q.error }, { status: 400 });

  const offer = await prisma.offer.create({
    data: offerData(q.value, {
      tenantId: lead.tenantId,
      leadId: lead.id,
      gender: lead.gender,
      adminId: auth.adminId,
      validityDays: lead.tenant.offerValidityDays,
    }),
  });
  return NextResponse.json(toOfferDto(offer), { status: 201 });
}
