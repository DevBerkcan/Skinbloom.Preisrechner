import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantAccess } from "@/lib/authz";
import { toLeadDto } from "@/lib/leadDto";
import { isLeadStatus, LEAD_STATUSES } from "@/lib/leads";
import { audit } from "@/lib/privacy";

export const dynamic = "force-dynamic";

/** Anfragen des Mandanten, neueste zuerst; optional nach Status gefiltert. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const guard = await requireTenantAccess((await params).slug);
  if (!guard.ok) return guard.response;
  const { auth, tenant } = guard.value;

  const status = request.nextUrl.searchParams.get("status");
  if (status && !isLeadStatus(status)) return NextResponse.json({ error: "Status ungültig" }, { status: 400 });

  const [leads, grouped] = await Promise.all([
    prisma.lead.findMany({
      where: { tenantId: tenant.id, ...(status ? { status } : {}) },
      orderBy: { createdAt: "desc" },
      take: 500,
      include: { offers: { orderBy: { createdAt: "desc" } } },
    }),
    prisma.lead.groupBy({ by: ["status"], where: { tenantId: tenant.id }, _count: true }),
  ]);
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s, grouped.find((g) => g.status === s)?._count ?? 0]));
  await audit({ action: "lead.list", tenantId: tenant.id, adminId: auth.adminId, details: { count: leads.length, status } });
  return NextResponse.json({ leads: leads.map(toLeadDto), counts });
}
