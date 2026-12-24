import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { canAccessTenant, requireAuth } from "@/lib/authz";

const notFound = () => NextResponse.json({ error: "Kunde nicht gefunden" }, { status: 404 });

/** Lädt den Kunden nur, wenn der angemeldete Admin ihn sehen darf. */
export async function loadOwnCustomer(params: Promise<{ id: string }>) {
  const guard = await requireAuth();
  if (!guard.ok) return { ok: false as const, response: guard.response };

  const { id } = await params;
  const customer = await prisma.customer.findUnique({ where: { id } });
  // Fremde Kunden wie nicht vorhandene behandeln, um nichts preiszugeben.
  if (!customer || !canAccessTenant(guard.value, customer.tenantId)) {
    return { ok: false as const, response: notFound() };
  }
  return { ok: true as const, customer, auth: guard.value };
}
