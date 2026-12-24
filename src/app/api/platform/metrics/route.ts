import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/authz";
import { metricsFor, parsePeriod } from "@/lib/metrics";

export const dynamic = "force-dynamic";

/** Kennzahlen aller Mandanten (ohne Papierkorb). Demo-Mandanten sind gekennzeichnet und zählen nicht in die Summe. */
export async function GET(request: NextRequest) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const days = parsePeriod(request.nextUrl.searchParams.get("days"));
  const tenants = await prisma.tenant.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true, slug: true, isActive: true, isDemo: true, plan: true, industry: true },
  });
  const metrics = await metricsFor(tenants.map((t) => t.id), days);
  const rows = tenants.map((t) => ({ tenant: t, metrics: metrics.find((m) => m.tenantId === t.id)! }));
  const real = rows.filter((r) => !r.tenant.isDemo).map((r) => r.metrics);
  const sum = (f: (m: (typeof real)[number]) => number) => real.reduce((a, m) => a + f(m), 0);
  return NextResponse.json({
    days,
    totals: {
      tenants: real.length,
      offers: sum((m) => m.offers.count),
      offerTotalCents: sum((m) => m.offers.totalCents),
      leads: sum((m) => m.leads.count),
      won: sum((m) => m.leads.won),
      newCustomers: sum((m) => m.customers.new),
    },
    rows,
  });
}
