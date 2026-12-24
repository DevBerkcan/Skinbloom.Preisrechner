import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { defer } from "@/lib/defer";
import { leadConfirmationMail, leadNotificationMail } from "@/lib/leadMail";
import { LEAD_CONSENT_VERSION, leadPayload, parseLeadInput } from "@/lib/leads";
import { sendMail } from "@/lib/mail";
import { offerData, publicBaseUrl, quoteSelection } from "@/lib/offers";
import { audit } from "@/lib/privacy";
import { findPublicTenant, priceModeOf, publicQuoteView } from "@/lib/publicCalc";
import { PUBLIC_LIMITS, noStore, notFoundJson, readJson, tooMany } from "@/lib/publicHttp";
import { clientIp, hit, hitAll } from "@/lib/rateLimit";
import { HONEYPOT_FIELD, checkFormToken } from "@/lib/spam";
import { deliverWebhook } from "@/lib/webhook";

export const dynamic = "force-dynamic";

const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

/**
 * Anfrage oder Terminwunsch aus dem öffentlichen Rechner.
 * Reihenfolge: Rate-Limit → Mandant → Spam-Prüfung → Eingaben → Preis auf dem Server → speichern → Mails/Webhook.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ip = clientIp(request.headers);
  const ipLimit = await hit("lead-ip", `${slug}|${ip}`, PUBLIC_LIMITS.leadsPerIp, 15 * 60);
  if (!ipLimit.ok) return tooMany(ipLimit);

  const tenant = await findPublicTenant(slug);
  if (!tenant) return notFoundJson();

  const body = await readJson(request, 20_000);
  if (body === "too-large") return NextResponse.json({ error: "Anfrage zu groß" }, { status: 413 });
  if (!body) return bad("Anfrage ungültig");

  // Bots bekommen eine scheinbar erfolgreiche Antwort, damit sie nicht nachbessern.
  const token = checkFormToken(slug, body.formToken);
  const honeypot = typeof body[HONEYPOT_FIELD] === "string" && (body[HONEYPOT_FIELD] as string).trim() !== "";
  if (honeypot || token === "too-fast") return NextResponse.json({ ok: true }, { status: 201, headers: noStore });
  if (token === "invalid") return bad("Formular ungültig. Bitte laden Sie die Seite neu.");
  if (token === "expired") return bad("Das Formular ist abgelaufen. Bitte laden Sie die Seite neu.");

  const parsed = parseLeadInput(body);
  if (!parsed.ok) return bad(parsed.error);
  const input = parsed.value;

  const serviceIds = body.serviceIds ?? [];
  const hasSelection = Array.isArray(serviceIds) && serviceIds.length > 0;
  // Ohne Dimension tragen Leistungen den Wert "" – deshalb nur prüfen, dass überhaupt einer mitkam.
  if (hasSelection && typeof body.gender !== "string") return bad("Auswahl ungültig");
  const q = hasSelection ? await quoteSelection(tenant.id, serviceIds, 0, { gender: input.gender ?? "", quantities: body.quantities }) : null;
  if (q && !q.ok) return bad(q.error);

  const limits = await hitAll([
    ["lead-tenant", tenant.id, PUBLIC_LIMITS.leadsPerTenant, 3600],
    ["lead-email", `${tenant.id}|${input.email.toLowerCase()}`, PUBLIC_LIMITS.leadsPerEmail, 24 * 3600],
  ]);
  if (!limits.ok) return tooMany(limits);

  const now = new Date();
  const { lead, offer } = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.create({
      data: {
        tenantId: tenant.id,
        kind: input.kind,
        name: input.name,
        email: input.email,
        phone: input.phone,
        message: input.message,
        preferredDate: input.preferredDate,
        preferredTime: input.preferredTime,
        gender: input.gender,
        source: input.source,
        consentAt: now,
        consentVersion: LEAD_CONSENT_VERSION,
      },
    });
    const offer =
      q?.ok && q.value.lines.length > 0
        ? await tx.offer.create({
            data: offerData(q.value, { tenantId: tenant.id, leadId: lead.id, gender: input.gender, validityDays: tenant.offerValidityDays, now }),
          })
        : null;
    return { lead, offer };
  });
  await audit({ action: "lead.create", tenantId: tenant.id, details: { leadId: lead.id, offerId: offer?.id ?? null, source: lead.source } });

  const adminUrl = `${publicBaseUrl(request.nextUrl.origin)}/${tenant.slug}/admin/leads?lead=${lead.id}`;
  await defer(async () => {
    const tasks: Promise<unknown>[] = [];
    if (tenant.contactEmail) {
      const m = leadNotificationMail(tenant, lead, offer, adminUrl);
      tasks.push(sendMail({ fromName: `Gentle Calc · ${tenant.name}`, to: tenant.contactEmail, replyTo: lead.email, ...m }));
    }
    const c = leadConfirmationMail(tenant, lead, offer);
    tasks.push(sendMail({ fromName: tenant.name, to: lead.email, replyTo: tenant.contactEmail, ...c }));
    tasks.push(deliverWebhook(tenant, "lead.created", leadPayload(lead, offer)));
    await Promise.allSettled(tasks);
  });

  return NextResponse.json(
    { ok: true, quote: q?.ok ? publicQuoteView(q.value, priceModeOf(tenant), true) : null },
    { status: 201, headers: noStore }
  );
}
