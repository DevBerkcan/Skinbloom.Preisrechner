/** Einrichtungsassistent: Stand und Prüfliste vor dem Veröffentlichen. */
import type { Tenant } from "@prisma/client";
import prisma from "@/lib/prisma";
import { canReplaceCatalog } from "@/lib/tenantLifecycle";
import { featureError } from "@/lib/plans";

export interface SetupCheck {
  key: "services" | "examples" | "contact" | "privacy" | "plan";
  ok: boolean;
  /** Pflicht fürs Veröffentlichen des öffentlichen Rechners */
  required: boolean;
  text: string;
}

export async function setupState(tenant: Tenant) {
  const [services, examples, canReplace] = await Promise.all([
    prisma.tenantService.count({ where: { tenantId: tenant.id, isActive: true } }),
    prisma.tenantService.count({ where: { tenantId: tenant.id, isActive: true, isExample: true } }),
    canReplaceCatalog(tenant.id),
  ]);
  const planBlocked = featureError(tenant, "publicCalculator");
  const checks: SetupCheck[] = [
    { key: "services", ok: services > 0, required: true, text: services > 0 ? `${services} aktive Leistungen` : "Noch keine aktiven Leistungen" },
    {
      key: "examples",
      ok: examples === 0,
      required: true,
      text: examples === 0 ? "Alle Preise geprüft" : `${examples} Beispielpreise noch nicht geprüft`,
    },
    {
      key: "contact",
      ok: Boolean(tenant.contactEmail),
      required: true,
      text: tenant.contactEmail ? "Kontakt-E-Mail hinterlegt (für Anfragen)" : "Kontakt-E-Mail fehlt (Anfragen kommen dort an)",
    },
    {
      key: "privacy",
      ok: Boolean(tenant.privacyNotice),
      required: false,
      text: tenant.privacyNotice ? "Datenschutzhinweis hinterlegt" : "Kein eigener Datenschutzhinweis – es gilt der Standardtext",
    },
    { key: "plan", ok: !planBlocked, required: true, text: planBlocked ?? "Öffentlicher Rechner im Tarif enthalten" },
  ];
  return {
    completed: Boolean(tenant.setupCompletedAt),
    industry: tenant.industry,
    canChangeIndustry: canReplace,
    branding: {
      logoUrl: tenant.logoUrl,
      mainColor: tenant.mainColor,
      secondaryColor: tenant.secondaryColor,
      contactEmail: tenant.contactEmail,
      contactPhone: tenant.contactPhone,
      website: tenant.website,
    },
    publicEnabled: tenant.publicEnabled,
    checks,
    canPublish: checks.every((c) => c.ok || !c.required),
  };
}
