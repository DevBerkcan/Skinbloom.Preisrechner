/**
 * Kennzahlen je Mandant für einen Zeitraum. Nur Zählwerte und Summen – keine Kundendaten.
 * Beträge in Cent; Angebotssummen = einmalige Summen (wiederkehrende separat nicht summiert).
 */
import prisma from "@/lib/prisma";

export const METRIC_PERIODS = [7, 30, 90, 365] as const;
export const parsePeriod = (raw: string | null): number => {
  const n = Number(raw);
  return (METRIC_PERIODS as readonly number[]).includes(n) ? n : 30;
};

export const LEAD_STATUSES = ["new", "contacted", "appointment", "won", "lost"] as const;

export interface TenantMetrics {
  tenantId: string;
  days: number;
  services: { active: number; examples: number };
  customers: { total: number; new: number };
  offers: { count: number; totalCents: number; averageCents: number; accepted: number; sent: number };
  leads: { count: number; byStatus: Record<(typeof LEAD_STATUSES)[number], number>; won: number; winRate: number | null; widget: number };
  team: { members: number; pendingInvites: number; lastLoginAt: string | null };
  publicEnabled: boolean;
}

/** Kennzahlen mehrerer Mandanten mit wenigen Gruppen-Abfragen. */
export async function metricsFor(tenantIds: string[], days: number, now = new Date()): Promise<TenantMetrics[]> {
  if (tenantIds.length === 0) return [];
  const since = new Date(now.getTime() - days * 86_400_000);
  const inTenants = { tenantId: { in: tenantIds } };

  const [tenants, activeServices, exampleServices, customers, newCustomers, offers, accepted, sent, leads, widgetLeads, team, pending] = await Promise.all([
    prisma.tenant.findMany({ where: { id: { in: tenantIds } }, select: { id: true, publicEnabled: true } }),
    prisma.tenantService.groupBy({ by: ["tenantId"], where: { ...inTenants, isActive: true }, _count: { _all: true } }),
    prisma.tenantService.groupBy({ by: ["tenantId"], where: { ...inTenants, isActive: true, isExample: true }, _count: { _all: true } }),
    prisma.customer.groupBy({ by: ["tenantId"], where: inTenants, _count: { _all: true } }),
    prisma.customer.groupBy({ by: ["tenantId"], where: { ...inTenants, createdAt: { gte: since } }, _count: { _all: true } }),
    prisma.offer.groupBy({ by: ["tenantId"], where: { ...inTenants, createdAt: { gte: since } }, _count: { _all: true }, _sum: { totalCents: true } }),
    prisma.offer.groupBy({ by: ["tenantId"], where: { ...inTenants, createdAt: { gte: since }, acceptedAt: { not: null } }, _count: { _all: true } }),
    prisma.offer.groupBy({ by: ["tenantId"], where: { ...inTenants, createdAt: { gte: since }, sentAt: { not: null } }, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["tenantId", "status"], where: { ...inTenants, createdAt: { gte: since } }, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["tenantId"], where: { ...inTenants, createdAt: { gte: since }, source: "widget" }, _count: { _all: true } }),
    prisma.admin.groupBy({ by: ["tenantId"], where: inTenants, _count: { _all: true }, _max: { lastLoginAt: true } }),
    prisma.admin.groupBy({ by: ["tenantId"], where: { ...inTenants, invitedAt: { not: null } }, _count: { _all: true } }),
  ]);

  const countOf = (rows: { tenantId: string | null; _count: { _all: number } }[], id: string) => rows.find((r) => r.tenantId === id)?._count._all ?? 0;

  return tenants.map((t) => {
    const offerRow = offers.find((o) => o.tenantId === t.id);
    const offerCount = offerRow?._count._all ?? 0;
    const totalCents = offerRow?._sum.totalCents ?? 0;
    const byStatus = Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as TenantMetrics["leads"]["byStatus"];
    for (const row of leads.filter((l) => l.tenantId === t.id)) {
      if (row.status in byStatus) byStatus[row.status as keyof typeof byStatus] += row._count._all;
    }
    const leadCount = Object.values(byStatus).reduce((a, b) => a + b, 0);
    const decided = byStatus.won + byStatus.lost;
    const teamRow = team.find((r) => r.tenantId === t.id);
    return {
      tenantId: t.id,
      days,
      services: { active: countOf(activeServices, t.id), examples: countOf(exampleServices, t.id) },
      customers: { total: countOf(customers, t.id), new: countOf(newCustomers, t.id) },
      offers: {
        count: offerCount,
        totalCents,
        averageCents: offerCount ? Math.round(totalCents / offerCount) : 0,
        accepted: countOf(accepted, t.id),
        sent: countOf(sent, t.id),
      },
      leads: {
        count: leadCount,
        byStatus,
        won: byStatus.won,
        // Abschlussquote nur über entschiedene Anfragen (gewonnen / (gewonnen + verloren))
        winRate: decided ? byStatus.won / decided : null,
        widget: countOf(widgetLeads, t.id),
      },
      team: {
        members: teamRow?._count._all ?? 0,
        pendingInvites: countOf(pending, t.id),
        lastLoginAt: teamRow?._max.lastLoginAt?.toISOString() ?? null,
      },
      publicEnabled: t.publicEnabled,
    };
  });
}
