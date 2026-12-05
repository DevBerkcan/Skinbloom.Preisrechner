import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import type { Tenant } from "@prisma/client";
import prisma from "@/lib/prisma";
import { requireAuth, requireTenantAccess } from "@/lib/authz";

/**
 * Absenderadresse muss bei Resend verifiziert sein. Pro Mandant ändern sich
 * nur Anzeigename und Antwortadresse (Reply-To = Kontakt-E-Mail des Mandanten).
 */
const FROM_ADDRESS = process.env.EMAIL_FROM_ADDRESS || "info@skinbloom.de";

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Anzeigename ohne Zeichen, die den From-Header kaputt machen würden. */
const displayName = (value: string) => value.replace(/[<>"\r\n]/g, "").trim();

function buildHtml(tenant: Tenant | null, customerName: string): string {
  const name = escapeHtml(tenant?.name || "Ihr Team");
  const color = /^#[0-9a-f]{6}$/i.test(tenant?.mainColor ?? "") ? tenant!.mainColor : "#c49994";
  const contact = [
    tenant?.contactPhone && `Telefon: ${escapeHtml(tenant.contactPhone)}`,
    tenant?.contactEmail && `E-Mail: ${escapeHtml(tenant.contactEmail)}`,
    tenant?.website && escapeHtml(tenant.website),
  ]
    .filter(Boolean)
    .join("<br>");

  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
      <h2 style="color: ${color};">Ihr persönliches Angebot</h2>
      <p>Hallo ${escapeHtml(customerName)},</p>
      <p>vielen Dank für Ihr Interesse an unseren Behandlungen!</p>
      <p>Im Anhang finden Sie Ihren individuellen Kostenvoranschlag.</p>
      <p>Bei Fragen stehen wir Ihnen gerne zur Verfügung.</p>
      <br>
      <p>Mit freundlichen Grüßen<br>Ihr ${name} Team</p>
      <hr style="border: none; border-top: 1px solid #ddd; margin: 20px 0;">
      <p style="font-size: 12px; color: #888;">${name}${contact ? "<br>" + contact : ""}</p>
    </div>
  `;
}

export async function POST(request: NextRequest) {
  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json(
      { error: "E-Mail-Service nicht konfiguriert. Bitte RESEND_API_KEY setzen." },
      { status: 500 }
    );
  }

  try {
    const formData = await request.formData();
    const email = formData.get("email");
    const customerName = formData.get("customerName");
    const pdfBlob = formData.get("pdf");
    const tenantSlug = formData.get("tenantSlug");

    // Mandant bestimmen: aus dem Formular (mit Rechteprüfung) oder dem eigenen Zugang.
    let tenant: Tenant | null = null;
    if (typeof tenantSlug === "string" && tenantSlug) {
      const guard = await requireTenantAccess(tenantSlug);
      if (!guard.ok) return guard.response;
      tenant = guard.value.tenant;
    } else {
      const guard = await requireAuth();
      if (!guard.ok) return guard.response;
      if (guard.value.tenantId) {
        tenant = await prisma.tenant.findUnique({ where: { id: guard.value.tenantId } });
      }
    }

    if (typeof email !== "string" || !email || typeof customerName !== "string" || !customerName || !(pdfBlob instanceof Blob)) {
      return NextResponse.json(
        { error: "E-Mail, Kundenname und PDF sind erforderlich" },
        { status: 400 }
      );
    }

    const pdfBuffer = Buffer.from(await pdfBlob.arrayBuffer());
    const senderName = displayName(tenant?.name || "Gentle Calc");

    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from: `${senderName} <${FROM_ADDRESS}>`,
      to: email,
      replyTo: tenant?.contactEmail || undefined,
      subject: `Ihr Kostenvoranschlag – ${senderName}`,
      html: buildHtml(tenant, customerName),
      attachments: [
        {
          filename: `Angebot_${customerName.replace(/[^\p{L}\p{N}]+/gu, "_")}.pdf`,
          content: pdfBuffer,
        },
      ],
    });

    if (error) {
      console.error("Resend error:", error);
      return NextResponse.json(
        { error: "Fehler beim Senden der E-Mail" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, id: data?.id });
  } catch (error) {
    console.error("Email send error:", error);
    return NextResponse.json(
      { error: "Fehler beim Senden der E-Mail" },
      { status: 500 }
    );
  }
}
