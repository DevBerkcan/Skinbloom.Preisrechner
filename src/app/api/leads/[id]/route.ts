import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { defer } from "@/lib/defer";
import { requireLeadAccess } from "@/lib/leadAccess";
import { toLeadDto } from "@/lib/leadDto";
import { isLeadStatus, LEAD_LIMITS, leadPayload } from "@/lib/leads";
import { audit } from "@/lib/privacy";
import { cleanText } from "@/lib/spam";
import { deliverWebhook } from "@/lib/webhook";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Ctx) {
  const guard = await requireLeadAccess((await params).id);
  if (!guard.ok) return guard.response;
  const { auth, lead } = guard.value;
  await audit({ action: "lead.view", tenantId: lead.tenantId, adminId: auth.adminId, details: { leadId: lead.id } });
  return NextResponse.json(toLeadDto(lead));
}

/** Status und interne Notiz ändern. Andere Felder stammen vom Interessenten und bleiben unverändert. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const guard = await requireLeadAccess((await params).id);
  if (!guard.ok) return guard.response;
  const { auth, lead } = guard.value;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Anfrage ungültig" }, { status: 400 });
  const data: { status?: string; statusChangedAt?: Date; internalNote?: string | null } = {};
  if (body.status !== undefined) {
    if (!isLeadStatus(body.status)) return NextResponse.json({ error: "Status ungültig" }, { status: 400 });
    if (body.status !== lead.status) {
      data.status = body.status;
      data.statusChangedAt = new Date();
    }
  }
  if (body.internalNote !== undefined) {
    if (body.internalNote !== null && typeof body.internalNote !== "string") {
      return NextResponse.json({ error: "Notiz ungültig" }, { status: 400 });
    }
    data.internalNote = cleanText(body.internalNote, LEAD_LIMITS.note);
  }

  const updated = await prisma.lead.update({ where: { id: lead.id }, data, include: { offers: { orderBy: { createdAt: "desc" } } } });
  await audit({
    action: "lead.update",
    tenantId: lead.tenantId,
    adminId: auth.adminId,
    details: { leadId: lead.id, fields: Object.keys(data), ...(data.status ? { from: lead.status, to: data.status } : {}) },
  });
  if (data.status) {
    await defer(() =>
      deliverWebhook(lead.tenant, "lead.status_changed", { previousStatus: lead.status, ...leadPayload(updated, updated.offers[0] ?? null) })
    );
  }
  return NextResponse.json(toLeadDto(updated));
}

/** Anfrage löschen (DSGVO); Angebote der Anfrage verschwinden mit. */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const guard = await requireLeadAccess((await params).id);
  if (!guard.ok) return guard.response;
  const { auth, lead } = guard.value;
  await prisma.lead.delete({ where: { id: lead.id } });
  await audit({ action: "lead.delete", tenantId: lead.tenantId, adminId: auth.adminId, details: { leadId: lead.id } });
  return NextResponse.json({ ok: true });
}
