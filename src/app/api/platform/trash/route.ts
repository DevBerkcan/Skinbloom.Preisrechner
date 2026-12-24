import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/authz";
import { confirmsName, purgeTenant, restoreTenant } from "@/lib/tenantLifecycle";

export const dynamic = "force-dynamic";

/** Papierkorb: Mandanten mit Löschdatum und Frist. */
export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const tenants = await prisma.tenant.findMany({
    where: { deletedAt: { not: null } },
    orderBy: { deletedAt: "desc" },
    select: { id: true, name: true, slug: true, deletedAt: true, purgeAfter: true, isDemo: true, _count: { select: { customers: true, services: true, admins: true } } },
  });
  return NextResponse.json(tenants);
}

/** { id, action: "restore" } oder { id, action: "purge", confirmName } (endgültig, sofort). */
export async function POST(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const body = (await request.json().catch(() => null)) as { id?: unknown; action?: unknown; confirmName?: unknown } | null;
  if (!body || typeof body.id !== "string") return NextResponse.json({ error: "Mandant fehlt" }, { status: 400 });
  const tenant = await prisma.tenant.findUnique({ where: { id: body.id }, select: { name: true, deletedAt: true } });
  if (!tenant?.deletedAt) return NextResponse.json({ error: "Mandant ist nicht im Papierkorb" }, { status: 404 });

  if (body.action === "restore") {
    const restored = await restoreTenant(body.id);
    return NextResponse.json({ success: true, isActive: restored?.isActive ?? false });
  }
  if (body.action === "purge") {
    if (!confirmsName(body.confirmName, tenant.name)) {
      return NextResponse.json({ error: "Bitte den Namen des Mandanten exakt eintippen" }, { status: 400 });
    }
    await purgeTenant(body.id);
    return NextResponse.json({ success: true });
  }
  return NextResponse.json({ error: "Unbekannte Aktion" }, { status: 400 });
}
