/**
 * Lebenszyklus von Mandanten: Papierkorb (Soft-Delete mit Frist), Wiederherstellen, endgültiges Löschen,
 * Demo-Mandanten je Branche und Neuaufbau aus einer Branchenvorlage.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { templateById, type IndustryTemplate } from "@/lib/templates";
import { createTemplateServices, templateTenantFields } from "@/lib/templateApply";

/** Frist im Papierkorb, bevor ein Mandant endgültig gelöscht wird */
export const DELETE_GRACE_DAYS = 30;

/** Löschen nur, wenn der Name exakt eingetippt wurde (Leerzeichen am Rand egal). */
export const confirmsName = (typed: unknown, name: string) => typeof typed === "string" && typed.trim() === name.trim();

export async function softDeleteTenant(id: string, now = new Date()) {
  const tenant = await prisma.tenant.findUnique({ where: { id } });
  if (!tenant || tenant.deletedAt) return null;
  return prisma.$transaction(async (tx) => {
    const updated = await tx.tenant.update({
      where: { id },
      data: {
        deletedAt: now,
        purgeAfter: new Date(now.getTime() + DELETE_GRACE_DAYS * 86_400_000),
        activeBeforeDelete: tenant.isActive,
        isActive: false,
        publicEnabled: tenant.publicEnabled, // bleibt gespeichert; öffentliche Seiten prüfen isActive
      },
    });
    // Alle Sitzungen der Mandanten-Admins sofort beenden; offene Links ungültig machen
    await tx.admin.updateMany({ where: { tenantId: id }, data: { sessionVersion: { increment: 1 } } });
    await tx.authToken.updateMany({ where: { admin: { tenantId: id }, usedAt: null }, data: { usedAt: now } });
    return updated;
  });
}

export async function restoreTenant(id: string) {
  const tenant = await prisma.tenant.findUnique({ where: { id } });
  if (!tenant?.deletedAt) return null;
  return prisma.tenant.update({
    where: { id },
    data: { deletedAt: null, purgeAfter: null, isActive: tenant.activeBeforeDelete ?? false, activeBeforeDelete: null },
  });
}

/** Löscht einen Mandanten mit allen Daten. Nur für Mandanten im Papierkorb. */
export async function purgeTenant(id: string) {
  const tenant = await prisma.tenant.findUnique({ where: { id }, select: { deletedAt: true } });
  if (!tenant?.deletedAt) return false;
  await prisma.$transaction([
    prisma.admin.deleteMany({ where: { tenantId: id } }),
    prisma.customer.deleteMany({ where: { tenantId: id } }),
    prisma.tenant.delete({ where: { id } }),
  ]);
  return true;
}

/** Vom Zeitplan: Mandanten, deren Frist abgelaufen ist, endgültig löschen. */
export async function purgeExpiredTenants(now = new Date()) {
  const due = await prisma.tenant.findMany({ where: { deletedAt: { not: null }, purgeAfter: { lte: now } }, select: { id: true } });
  let purged = 0;
  for (const t of due) if (await purgeTenant(t.id)) purged++;
  return purged;
}

// --- Branchenvorlage neu aufbauen (Demo-Reset, Assistent) ---

type Db = Prisma.TransactionClient;

/** Entfernt Leistungen, Kategorien, Bedingungen; bei `withCustomerData` auch Kunden, Angebote, Anfragen. */
async function clearCatalog(db: Db, tenantId: string, withCustomerData: boolean) {
  if (withCustomerData) {
    await db.offer.deleteMany({ where: { tenantId } });
    await db.lead.deleteMany({ where: { tenantId } });
    await db.customer.deleteMany({ where: { tenantId } });
    await db.webhookDelivery.deleteMany({ where: { tenantId } });
  }
  await db.serviceCondition.deleteMany({ where: { tenantId } });
  await db.tenantService.deleteMany({ where: { tenantId } });
  await db.tenantServiceType.deleteMany({ where: { tenantId } });
}

export async function rebuildFromTemplate(tenantId: string, template: IndustryTemplate, opts: { examples: boolean; withCustomerData: boolean }) {
  return prisma.$transaction(
    async (tx) => {
      await clearCatalog(tx, tenantId, opts.withCustomerData);
      await tx.tenant.update({ where: { id: tenantId }, data: templateTenantFields(template) });
      return opts.examples ? createTemplateServices(tx, tenantId, template) : 0;
    },
    { timeout: 60_000 }
  );
}

/**
 * Darf der Assistent die Branche (und damit alle Leistungen) austauschen?
 * Nur solange nichts Eigenes existiert: keine Kunden, Angebote, Anfragen und nur unveränderte Beispiel-Leistungen.
 */
export async function canReplaceCatalog(tenantId: string): Promise<boolean> {
  const [customers, offers, leads, own] = await Promise.all([
    prisma.customer.count({ where: { tenantId } }),
    prisma.offer.count({ where: { tenantId } }),
    prisma.lead.count({ where: { tenantId } }),
    prisma.tenantService.count({ where: { tenantId, isExample: false } }),
  ]);
  return customers + offers + leads + own === 0;
}

// --- Demo-Mandanten ---

export const demoSlug = (industry: string) => `demo-${industry}`;

/** Legt den Demo-Mandanten einer Branche an oder setzt ihn auf den Ausgangszustand zurück. */
export async function resetDemoTenant(industry: string): Promise<{ ok: true; tenantId: string; created: boolean; services: number } | { ok: false; error: string; status: number }> {
  const template = templateById(industry);
  if (!template) return { ok: false, error: "Unbekannte Branche", status: 400 };
  const slug = demoSlug(template.id);
  let tenant = await prisma.tenant.findUnique({ where: { slug } });
  if (tenant && !tenant.isDemo) return { ok: false, error: `Der Slug ${slug} gehört einem echten Mandanten`, status: 409 };
  if (tenant?.deletedAt) return { ok: false, error: "Der Demo-Mandant liegt im Papierkorb", status: 409 };
  const created = !tenant;
  const demoFields = {
    name: `Demo ${template.label}`,
    isDemo: true,
    isActive: true,
    publicEnabled: true,
    publicPriceMode: "immediate",
    setupCompletedAt: new Date(),
    logoUrl: null,
    mainColor: "#059669",
    secondaryColor: "#D4A574",
    webhookUrl: null,
    webhookSecret: null,
    embedOrigins: [],
  };
  if (!tenant) tenant = await prisma.tenant.create({ data: { slug, ...demoFields } });
  else await prisma.tenant.update({ where: { id: tenant.id }, data: demoFields });
  const services = await rebuildFromTemplate(tenant.id, template, { examples: true, withCustomerData: true });
  return { ok: true, tenantId: tenant.id, created, services };
}
