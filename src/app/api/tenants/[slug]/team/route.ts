import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { isRole, requireTenantOwner } from "@/lib/authz";
import { inviteMember, normalizeEmail, resendInvite, teamSelect, wouldLeaveNoOwner } from "@/lib/accounts";
import { limitError } from "@/lib/plans";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ slug: string }> };
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Team des Mandanten mit Höchstrabatten. */
export async function GET(_request: NextRequest, { params }: Ctx) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const { tenant, auth } = guard.value;
  const members = await prisma.admin.findMany({ where: { tenantId: tenant.id }, select: teamSelect, orderBy: [{ role: "asc" }, { username: "asc" }] });
  return NextResponse.json({
    members: members.map(({ totpEnabledAt: _t, ...m }) => m),
    me: auth.adminId,
    maxDiscountStaff: tenant.maxDiscountStaff,
    maxDiscountOwner: tenant.maxDiscountOwner,
    canEditOwnerLimit: auth.isSuperAdmin,
  });
}

/** Einladen: { email, role } – oder { action: "resend", id } */
export async function POST(request: NextRequest, { params }: Ctx) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const { tenant, auth } = guard.value;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad("Anfrage ungültig");

  if (body.action === "resend") {
    const member = typeof body.id === "string" ? await prisma.admin.findFirst({ where: { id: body.id, tenantId: tenant.id } }) : null;
    if (!member) return bad("Zugang nicht gefunden", 404);
    const result = await resendInvite(member.id, auth.username, request.nextUrl.origin);
    return result.ok ? NextResponse.json(result) : bad(result.error, result.status);
  }

  const email = normalizeEmail(body.email);
  if (!email) return bad("Bitte eine gültige E-Mail-Adresse angeben");
  if (!isRole(body.role)) return bad("Rolle muss Inhaber oder Mitarbeiter sein");
  const planError = await limitError(tenant.id, "team");
  if (planError) return bad(planError, 403);
  const result = await inviteMember({ tenantId: tenant.id, email, role: body.role, invitedBy: auth.username, origin: request.nextUrl.origin });
  if (!result.ok) return bad(result.error, result.status);
  return NextResponse.json(result, { status: 201 });
}

/** Rolle ändern: { id, role }. Der letzte Inhaber bleibt Inhaber. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const { tenant } = guard.value;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.id !== "string" || !isRole(body.role)) return bad("Anfrage ungültig");
  const member = await prisma.admin.findFirst({ where: { id: body.id, tenantId: tenant.id } });
  if (!member) return bad("Zugang nicht gefunden", 404);
  if (member.role === body.role) return NextResponse.json({ success: true });
  if (member.role === "owner" && body.role === "staff" && (await wouldLeaveNoOwner(tenant.id, member.id))) {
    return bad("Es muss mindestens ein Inhaber bleiben", 409);
  }
  // Rollenwechsel beendet bestehende Sitzungen des Zugangs
  const updated = await prisma.admin.update({
    where: { id: member.id },
    data: { role: body.role, sessionVersion: { increment: 1 } },
    select: teamSelect,
  });
  return NextResponse.json(updated);
}

/** Zugang entfernen: ?id=… (nicht sich selbst, nicht den letzten Inhaber). */
export async function DELETE(request: NextRequest, { params }: Ctx) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const { tenant, auth } = guard.value;
  const id = request.nextUrl.searchParams.get("id");
  const member = id ? await prisma.admin.findFirst({ where: { id, tenantId: tenant.id } }) : null;
  if (!member) return bad("Zugang nicht gefunden", 404);
  if (member.id === auth.adminId) return bad("Den eigenen Zugang kann man nicht entfernen");
  if (member.role === "owner" && !member.invitedAt && (await wouldLeaveNoOwner(tenant.id, member.id))) {
    return bad("Es muss mindestens ein Inhaber bleiben", 409);
  }
  await prisma.admin.delete({ where: { id: member.id } });
  return NextResponse.json({ success: true });
}
