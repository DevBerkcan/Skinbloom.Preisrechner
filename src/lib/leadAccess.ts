import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { canAccessTenant, forbidden, requireAuth, type AuthContext } from "@/lib/authz";

/** Lädt eine Anfrage und prüft, ob der angemeldete Admin ihren Mandanten sehen darf. */
export async function requireLeadAccess(id: string) {
  const guard = await requireAuth();
  if (!guard.ok) return guard;
  const lead = await prisma.lead.findUnique({
    where: { id },
    include: { tenant: true, offers: { orderBy: { createdAt: "desc" } } },
  });
  // Fremde Anfragen sind für Unbefugte nicht von fehlenden zu unterscheiden.
  if (!lead) return { ok: false as const, response: NextResponse.json({ error: "Anfrage nicht gefunden" }, { status: 404 }) };
  if (!canAccessTenant(guard.value, lead.tenantId)) return { ok: false as const, response: forbidden() };
  return { ok: true as const, value: { auth: guard.value as AuthContext, lead } };
}
