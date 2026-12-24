import type { Tenant } from "@prisma/client";
import { priceModeOf } from "@/lib/publicCalc";

/** Einstellungen des Online-Rechners. Das Webhook-Geheimnis sieht nur, wer den Mandanten verwalten darf. */
export function settingsDto(t: Tenant) {
  return {
    publicEnabled: t.publicEnabled,
    publicPriceMode: priceModeOf(t),
    embedOrigins: t.embedOrigins,
    offerValidityDays: t.offerValidityDays,
    webhookUrl: t.webhookUrl,
    webhookSecret: t.webhookSecret,
    contactEmail: t.contactEmail,
  };
}
