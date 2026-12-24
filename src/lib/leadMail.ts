/** E-Mails rund um Online-Anfragen und Angebotsannahme. Alle Nutzereingaben werden escaped. */
import type { Lead, Offer, Tenant } from "@prisma/client";
import { formatCents } from "@/lib/financing";
import { LEAD_KIND_LABELS, PREFERRED_TIME_LABELS, formatDateDe, formatPlainDate, type LeadKind } from "@/lib/leads";
import { brandColor, brandedMail, escapeHtml } from "@/lib/mail";
import { priceModeOf, priceRange } from "@/lib/publicCalc";
import type { QuoteLine, RecurringTotal } from "@/lib/quote";
import { INTERVAL_ADJECTIVE, lineDetail, linePrice, recurringText, totalText } from "@/lib/lineText";
import { formatQuantity } from "@/lib/quantity";
import { dimensionOf } from "@/lib/terms";

const linesOf = (offer: Offer | null) => (offer ? (offer.lines as unknown as QuoteLine[]) : []);
const recurringOf = (offer: Offer | null): RecurringTotal[] =>
  offer && Array.isArray(offer.recurring) ? (offer.recurring as unknown as RecurringTotal[]) : [];

/** Menge und Intervall ohne Preisangaben (für Modi ohne Einzelpreise). */
const plainDetail = (l: QuoteLine) =>
  [l.quantity !== undefined ? `${formatQuantity(l.quantity)}${l.unit ? ` ${l.unit}` : ""}` : "", l.interval ? INTERVAL_ADJECTIVE[l.interval] : ""]
    .filter(Boolean)
    .join(" · ");

function linesTable(offer: Offer | null, withPrices: boolean): string {
  const lines = linesOf(offer);
  if (lines.length === 0) return "<p><em>Keine Leistungen ausgewählt.</em></p>";
  const rows = lines
    .map((l) => {
      const detail = withPrices ? lineDetail(l) : plainDetail(l);
      return `<tr><td style="padding:4px 8px;border-bottom:1px solid #eee;">${escapeHtml(l.name)}${
        detail ? `<br><span style="font-size:12px;color:#888;">${escapeHtml(detail)}</span>` : ""
      }</td>${withPrices ? `<td style="padding:4px 8px;border-bottom:1px solid #eee;text-align:right;">${escapeHtml(linePrice(l))}</td>` : ""}</tr>`;
    })
    .join("");
  return `<table style="border-collapse:collapse;width:100%;margin:8px 0;">${rows}</table>`;
}

/** "186,00 € zzgl. monatlich 120,00 €" */
function sumText(offer: Offer): string {
  return [totalText(offer.totalCents, offer.priceFrom), ...recurringOf(offer).map((r) => recurringText(r, offer.priceFrom))].join(" ");
}

function appointmentText(lead: Lead): string {
  if (lead.kind !== "appointment" || !lead.preferredDate) return "";
  const time = lead.preferredTime ? ` (${PREFERRED_TIME_LABELS[lead.preferredTime as keyof typeof PREFERRED_TIME_LABELS] ?? ""})` : "";
  return `${formatPlainDate(lead.preferredDate)}${time}`;
}

/** Benachrichtigung an den Betrieb. */
export function leadNotificationMail(tenant: Tenant, lead: Lead, offer: Offer | null, adminUrl: string) {
  const kind = LEAD_KIND_LABELS[lead.kind as LeadKind] ?? "Anfrage";
  const appointment = appointmentText(lead);
  const rows = [
    ["Name", lead.name],
    ["E-Mail", lead.email],
    ["Telefon", lead.phone],
    ["Art", kind],
    ["Wunschtermin", appointment || null],
    [dimensionOf(tenant)?.label ?? "Auswahl", lead.gender],
    ["Quelle", lead.source === "widget" ? "Widget auf Ihrer Website" : "Online-Rechner"],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<tr><td style="padding:2px 8px 2px 0;color:#666;">${k}</td><td>${escapeHtml(String(v))}</td></tr>`)
    .join("");
  const body = `
    <table style="border-collapse:collapse;">${rows}</table>
    ${lead.message ? `<p style="white-space:pre-wrap;border-left:3px solid #ddd;padding-left:8px;">${escapeHtml(lead.message)}</p>` : ""}
    <h3 style="font-size:15px;margin-top:16px;">Auswahl</h3>
    ${linesTable(offer, true)}
    ${offer ? `<p><strong>Summe: ${escapeHtml(sumText(offer))}</strong> (ohne Rabatt)</p>` : ""}
    <p><a href="${escapeHtml(adminUrl)}">Anfrage in Gentle Calc öffnen</a></p>`;
  return {
    subject: `Neue ${kind}: ${lead.name}`,
    html: brandedMail(tenant, `Neue ${kind} über den Online-Rechner`, body),
  };
}

/** Eingangsbestätigung an den Interessenten – zeigt den Preis so, wie der Modus es erlaubt. */
export function leadConfirmationMail(tenant: Tenant, lead: Lead, offer: Offer | null) {
  const mode = priceModeOf(tenant);
  let price = "";
  if (offer && (offer.totalCents > 0 || recurringOf(offer).length > 0)) {
    if (mode === "range") {
      const once = offer.totalCents > 0 ? [`ca. ${formatCents(priceRange(offer.totalCents).lowCents)} – ${formatCents(priceRange(offer.totalCents).highCents)}`] : [];
      const parts = [
        ...once,
        ...recurringOf(offer).map((r) => {
          const range = priceRange(r.totalCents);
          return `${INTERVAL_ADJECTIVE[r.interval]} ca. ${formatCents(range.lowCents)} – ${formatCents(range.highCents)}`;
        }),
      ];
      price = `<p>Voraussichtlicher Preis: <strong>${escapeHtml(parts.join(", zzgl. "))}</strong></p>`;
    } else {
      price = `<p>Voraussichtlicher Preis: <strong>${escapeHtml(sumText(offer))}</strong></p>`;
    }
  }
  const appointment = appointmentText(lead);
  const body = `
    <p>Hallo ${escapeHtml(lead.name)},</p>
    <p>vielen Dank für Ihre ${lead.kind === "appointment" ? "Terminanfrage" : "Anfrage"}. Wir melden uns so bald wie möglich bei Ihnen.</p>
    ${appointment ? `<p>Ihr Wunschtermin: <strong>${escapeHtml(appointment)}</strong>. Der Termin ist erst nach unserer Bestätigung verbindlich.</p>` : ""}
    ${linesTable(offer, mode !== "range")}
    ${price}
    <p style="font-size:12px;color:#888;">Diese Angaben sind unverbindlich. Das verbindliche Angebot erhalten Sie nach einer persönlichen Beratung.</p>
    <p>Mit freundlichen Grüßen<br>Ihr ${escapeHtml(tenant.name)} Team</p>`;
  return {
    subject: `Ihre Anfrage bei ${tenant.name}`,
    html: brandedMail(tenant, "Vielen Dank für Ihre Anfrage", body),
  };
}

/** Angebot per E-Mail (PDF im Anhang) mit Annahme-Link. */
export function offerMail(tenant: Tenant, recipientName: string, offer: Offer, acceptUrl: string) {
  const until = offer.validUntil ? formatDateDe(offer.validUntil) : null;
  const body = `
    <p>Hallo ${escapeHtml(recipientName)},</p>
    <p>vielen Dank für Ihr Interesse! Im Anhang finden Sie Ihr persönliches Angebot über <strong>${escapeHtml(sumText(offer))}</strong>.</p>
    ${until ? `<p>Das Angebot ist gültig bis <strong>${escapeHtml(until)}</strong>.</p>` : ""}
    <p style="margin:24px 0;"><a href="${escapeHtml(acceptUrl)}" style="background:${brandColor(tenant.mainColor)};color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block;">Angebot ansehen und annehmen</a></p>
    <p style="font-size:12px;color:#888;">Falls der Knopf nicht funktioniert: ${escapeHtml(acceptUrl)}</p>
    <p>Bei Fragen stehen wir Ihnen gerne zur Verfügung.</p>
    <p>Mit freundlichen Grüßen<br>Ihr ${escapeHtml(tenant.name)} Team</p>`;
  return { subject: `Ihr Angebot – ${tenant.name}`, html: brandedMail(tenant, "Ihr persönliches Angebot", body) };
}

/** Meldung an den Betrieb, dass ein Angebot angenommen wurde. */
export function offerAcceptedMail(tenant: Tenant, recipientName: string, offer: Offer) {
  const body = `
    <p><strong>${escapeHtml(recipientName)}</strong> hat das Angebot über <strong>${escapeHtml(sumText(offer))}</strong> online angenommen.</p>
    ${linesTable(offer, true)}
    <p>Bitte melden Sie sich zur Terminabstimmung.</p>`;
  return { subject: `Angebot angenommen: ${recipientName}`, html: brandedMail(tenant, "Angebot angenommen", body) };
}
