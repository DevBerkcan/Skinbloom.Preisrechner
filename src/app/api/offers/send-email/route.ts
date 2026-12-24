import { NextRequest, NextResponse } from "next/server";
import type { Tenant } from "@prisma/client";
import prisma from "@/lib/prisma";
import { requireAuth, requireTenantAccess } from "@/lib/authz";
import { offerMail } from "@/lib/leadMail";
import { mailConfigured, sendMail } from "@/lib/mail";
import { isExpired, newAcceptToken, publicBaseUrl } from "@/lib/offers";
import { audit } from "@/lib/privacy";

const MAX_PDF_BYTES = 5 * 1024 * 1024;

/**
 * Versendet ein gespeichertes Angebot (Beratung oder Online-Anfrage) als PDF mit Annahme-Link.
 * Empfänger und Betrag kommen aus der Datenbank, nie aus dem Formular.
 */
export async function POST(request: NextRequest) {
  // Erst anmelden, dann alles andere – sonst verrät die Route Interna an Fremde.
  const authGuard = await requireAuth();
  if (!authGuard.ok) return authGuard.response;

  try {
    const formData = await request.formData();
    const offerId = formData.get("offerId");
    const pdfBlob = formData.get("pdf");
    const tenantSlug = formData.get("tenantSlug");

    // Mandant bestimmen: aus dem Formular (mit Rechteprüfung) oder dem eigenen Zugang.
    let tenant: Tenant | null = null;
    if (typeof tenantSlug === "string" && tenantSlug) {
      const guard = await requireTenantAccess(tenantSlug);
      if (!guard.ok) return guard.response;
      tenant = guard.value.tenant;
    } else if (authGuard.value.tenantId) {
      tenant = await prisma.tenant.findUnique({ where: { id: authGuard.value.tenantId } });
    }

    if (!tenant) return NextResponse.json({ error: "Mandant fehlt (tenantSlug)" }, { status: 400 });
    if (typeof offerId !== "string" || !offerId || !(pdfBlob instanceof Blob)) {
      return NextResponse.json({ error: "Angebot und PDF sind erforderlich" }, { status: 400 });
    }
    if (pdfBlob.size > MAX_PDF_BYTES) return NextResponse.json({ error: "PDF ist zu groß" }, { status: 413 });

    const offer = await prisma.offer.findFirst({
      where: { id: offerId, tenantId: tenant.id },
      include: {
        customer: { select: { email: true, firstName: true, lastName: true } },
        lead: { select: { email: true, name: true } },
      },
    });
    if (!offer) return NextResponse.json({ error: "Angebot nicht gefunden" }, { status: 404 });
    const email = offer.customer ? offer.customer.email : offer.lead?.email;
    if (!email) return NextResponse.json({ error: "Für diesen Kunden ist keine E-Mail-Adresse hinterlegt" }, { status: 400 });
    if (offer.acceptedAt) return NextResponse.json({ error: "Dieses Angebot wurde bereits angenommen" }, { status: 409 });
    if (isExpired(offer)) {
      return NextResponse.json({ error: "Dieses Angebot ist abgelaufen. Bitte ein neues Angebot erstellen." }, { status: 409 });
    }
    const recipientName = offer.customer ? `${offer.customer.firstName} ${offer.customer.lastName}`.trim() : offer.lead!.name;

    if (!mailConfigured()) {
      return NextResponse.json({ error: "E-Mail-Service nicht konfiguriert. Bitte RESEND_API_KEY setzen." }, { status: 500 });
    }

    // Jeder Versand erzeugt einen neuen Annahme-Link; ältere Links werden damit ungültig.
    const { token, hash } = newAcceptToken();
    const acceptUrl = `${publicBaseUrl(request.nextUrl.origin)}/a/${token}`;
    const mail = offerMail(tenant, recipientName, offer, acceptUrl);
    const sent = await sendMail({
      fromName: tenant.name || "Gentle Calc",
      to: email,
      replyTo: tenant.contactEmail,
      ...mail,
      attachments: [
        {
          filename: `Angebot_${recipientName.replace(/[^\p{L}\p{N}]+/gu, "_")}.pdf`,
          content: Buffer.from(await pdfBlob.arrayBuffer()),
        },
      ],
    });
    if (!sent.ok) return NextResponse.json({ error: sent.error }, { status: 500 });

    await prisma.offer.update({ where: { id: offer.id }, data: { sentAt: new Date(), acceptTokenHash: hash } });
    await audit({
      action: "offer.sent",
      tenantId: tenant.id,
      adminId: authGuard.value.adminId,
      customerId: offer.customerId,
      details: { offerId: offer.id, leadId: offer.leadId },
    });
    return NextResponse.json({ success: true, id: sent.id });
  } catch (error) {
    console.error("Email send error:", error);
    return NextResponse.json({ error: "Fehler beim Senden der E-Mail" }, { status: 500 });
  }
}
