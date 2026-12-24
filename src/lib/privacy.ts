import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";

export * from "./privacyText";
import { MAX_HEALTH_LENGTH } from "./privacyText";

export type AuditAction =
  | "customer.list"
  | "customer.view"
  | "customer.create"
  | "customer.update"
  | "customer.delete"
  | "customer.export"
  | "customer.purge"
  | "customer.health-consent-withdrawn"
  | "offer.sent"
  | "offer.accepted"
  | "lead.create"
  | "lead.list"
  | "lead.view"
  | "lead.update"
  | "lead.delete"
  | "lead.purge";

/** Schreibt einen Protokolleintrag. Keine Kundendaten in `details` ablegen. */
export async function audit(entry: {
  action: AuditAction;
  tenantId: string | null;
  adminId?: string | null;
  customerId?: string | null;
  details?: Prisma.InputJsonValue;
}) {
  await prisma.auditLog.create({
    data: {
      action: entry.action,
      tenantId: entry.tenantId,
      adminId: entry.adminId ?? null,
      customerId: entry.customerId ?? null,
      details: entry.details,
    },
  });
}

/** Felder für Listen: ohne Gesundheitsangaben (Datensparsamkeit). */
export const customerListSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  gender: true,
  notes: true,
  selectedAreas: true,
  totalPrice: true,
  createdAt: true,
  updatedAt: true,
  tenantId: true,
  healthConsentAt: true,
} as const;

/** Stichtag für die Löschfrist. */
export function retentionCutoff(months: number, now = new Date()): Date {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - months);
  return cutoff;
}

/**
 * Löscht Kunden, die länger als die Löschfrist des Mandanten nicht geändert wurden.
 * Ohne tenantId: alle Mandanten mit gesetzter Frist. Liefert die Anzahl je Mandant.
 */
export async function purgeExpiredCustomers(opts: { tenantId?: string; now?: Date } = {}) {
  const tenants = await prisma.tenant.findMany({
    where: { retentionMonths: { not: null }, ...(opts.tenantId ? { id: opts.tenantId } : {}) },
    select: { id: true, retentionMonths: true },
  });
  const result: Record<string, number> = {};
  for (const t of tenants) {
    const cutoff = retentionCutoff(t.retentionMonths!, opts.now);
    const expired = await prisma.customer.findMany({
      where: { tenantId: t.id, updatedAt: { lt: cutoff } },
      select: { id: true },
    });
    if (expired.length === 0) continue;
    await prisma.customer.deleteMany({ where: { id: { in: expired.map((c) => c.id) } } });
    await prisma.auditLog.createMany({
      data: expired.map((c) => ({
        action: "customer.purge",
        tenantId: t.id,
        customerId: c.id,
        details: { retentionMonths: t.retentionMonths, cutoff: cutoff.toISOString() },
      })),
    });
    result[t.id] = expired.length;
  }
  return result;
}

/** Normalisiert Gesundheitsangaben; leer → null. */
export function normalizeHealthInfo(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, MAX_HEALTH_LENGTH) : null;
}

/**
 * Löscht Online-Anfragen (samt Angeboten), die länger als die Löschfrist des Mandanten
 * nicht geändert wurden. Gleiche Frist wie bei Kunden.
 */
export async function purgeExpiredLeads(opts: { tenantId?: string; now?: Date } = {}) {
  const tenants = await prisma.tenant.findMany({
    where: { retentionMonths: { not: null }, ...(opts.tenantId ? { id: opts.tenantId } : {}) },
    select: { id: true, retentionMonths: true },
  });
  const result: Record<string, number> = {};
  for (const t of tenants) {
    const cutoff = retentionCutoff(t.retentionMonths!, opts.now);
    const expired = await prisma.lead.findMany({ where: { tenantId: t.id, updatedAt: { lt: cutoff } }, select: { id: true } });
    if (expired.length === 0) continue;
    await prisma.lead.deleteMany({ where: { id: { in: expired.map((l) => l.id) } } });
    await prisma.auditLog.createMany({
      data: expired.map((l) => ({
        action: "lead.purge",
        tenantId: t.id,
        details: { leadId: l.id, retentionMonths: t.retentionMonths, cutoff: cutoff.toISOString() },
      })),
    });
    result[t.id] = expired.length;
  }
  return result;
}

/** Webhook-Protokoll nach 90 Tagen löschen. */
export async function purgeWebhookDeliveries(now = new Date()) {
  const cutoff = new Date(now.getTime() - 90 * 24 * 3600 * 1000);
  return (await prisma.webhookDelivery.deleteMany({ where: { createdAt: { lt: cutoff } } })).count;
}
