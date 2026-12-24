import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantOwner } from "@/lib/authz";
import { isValidDiscountLimit } from "@/lib/discountLimit";

export const dynamic = "force-dynamic";

/**
 * Höchstrabatte: { maxDiscountStaff } (Inhaber) und { maxDiscountOwner } (nur Superadmin).
 * null = ohne Grenze.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const { tenant, auth } = guard.value;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Anfrage ungültig" }, { status: 400 });
  const data: { maxDiscountStaff?: number | null; maxDiscountOwner?: number | null } = {};
  for (const key of ["maxDiscountStaff", "maxDiscountOwner"] as const) {
    if (body[key] === undefined) continue;
    if (key === "maxDiscountOwner" && !auth.isSuperAdmin) {
      return NextResponse.json({ error: "Den Höchstrabatt für Inhaber legt Gentle Calc fest" }, { status: 403 });
    }
    const v = body[key] === "" ? null : body[key];
    if (!isValidDiscountLimit(v)) {
      return NextResponse.json({ error: "Höchstrabatt muss zwischen 0 und 100 % liegen (leer = ohne Grenze)" }, { status: 400 });
    }
    data[key] = v;
  }
  const updated = await prisma.tenant.update({ where: { id: tenant.id }, data, select: { maxDiscountStaff: true, maxDiscountOwner: true } });
  return NextResponse.json(updated);
}
