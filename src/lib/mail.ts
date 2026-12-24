/** Gemeinsame E-Mail-Bausteine (Resend). Absender muss bei Resend verifiziert sein. */
import { Resend } from "resend";

export const FROM_ADDRESS = process.env.EMAIL_FROM_ADDRESS || "info@skinbloom.de";

export const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Anzeigename ohne Zeichen, die den From-Header kaputt machen würden. */
export const displayName = (value: string) => value.replace(/[<>"\r\n]/g, "").trim();

/** Betreffzeilen ohne Zeilenumbrüche (Header-Injection). */
export const headerSafe = (value: string) => value.replace(/[\r\n]+/g, " ").trim();

export const brandColor = (hex: string | null | undefined) => (/^#[0-9a-f]{6}$/i.test(hex ?? "") ? hex! : "#059669");

export const mailConfigured = () => Boolean(process.env.RESEND_API_KEY);

export interface MailInput {
  fromName: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  html: string;
  attachments?: { filename: string; content: Buffer }[];
}

/** Sendet eine E-Mail. Liefert die Resend-ID oder einen Fehlertext – wirft nicht. */
export async function sendMail(input: MailInput): Promise<{ ok: true; id?: string } | { ok: false; error: string }> {
  if (!mailConfigured()) return { ok: false, error: "E-Mail-Service nicht konfiguriert" };
  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from: `${displayName(input.fromName || "Gentle Calc")} <${FROM_ADDRESS}>`,
      to: input.to,
      replyTo: input.replyTo || undefined,
      subject: headerSafe(input.subject),
      html: input.html,
      attachments: input.attachments,
    });
    if (error) {
      console.error("Resend error:", error);
      return { ok: false, error: "Fehler beim Senden der E-Mail" };
    }
    return { ok: true, id: data?.id };
  } catch (error) {
    console.error("Mail error:", error);
    return { ok: false, error: "Fehler beim Senden der E-Mail" };
  }
}

/** Rahmen im Mandanten-Branding für alle E-Mails. `body` ist bereits escaptes HTML. */
export function brandedMail(
  tenant: { name: string; mainColor?: string | null; contactEmail?: string | null; contactPhone?: string | null; website?: string | null },
  title: string,
  body: string
): string {
  const name = escapeHtml(tenant.name || "Ihr Team");
  const contact = [
    tenant.contactPhone && `Telefon: ${escapeHtml(tenant.contactPhone)}`,
    tenant.contactEmail && `E-Mail: ${escapeHtml(tenant.contactEmail)}`,
    tenant.website && escapeHtml(tenant.website),
  ]
    .filter(Boolean)
    .join("<br>");
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
      <h2 style="color: ${brandColor(tenant.mainColor)};">${escapeHtml(title)}</h2>
      ${body}
      <hr style="border: none; border-top: 1px solid #ddd; margin: 20px 0;">
      <p style="font-size: 12px; color: #888;">${name}${contact ? "<br>" + contact : ""}</p>
    </div>
  `;
}
