import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantOwner } from "@/lib/authz";
import { deliverWebhook, newWebhookSecret } from "@/lib/webhook";

export const dynamic = "force-dynamic";

/** action "rotate": neues Geheimnis; action "test": Ping-Ereignis senden und Ergebnis zeigen. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const { tenant } = guard.value;
  const body = (await request.json().catch(() => null)) as { action?: unknown } | null;

  if (body?.action === "rotate") {
    const updated = await prisma.tenant.update({ where: { id: tenant.id }, data: { webhookSecret: newWebhookSecret() } });
    return NextResponse.json({ webhookSecret: updated.webhookSecret });
  }
  if (body?.action === "test") {
    if (!tenant.webhookUrl) return NextResponse.json({ error: "Keine Webhook-URL eingerichtet" }, { status: 400 });
    const result = await deliverWebhook(tenant, "ping", { message: "Test aus Gentle Calc" });
    return NextResponse.json(result);
  }
  return NextResponse.json({ error: "Unbekannte Aktion" }, { status: 400 });
}
