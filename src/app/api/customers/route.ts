import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth, requireTenantAccess } from "@/lib/authz";

/**
 * Ermittelt, welcher Mandant gemeint ist:
 * - mit `slug` → dieser Mandant (nur wenn der Admin Zugriff hat)
 * - ohne `slug` → Mandanten-Admin: der eigene; Superadmin: keiner (= alle)
 */
async function resolveTenantScope(slug: string | null) {
  if (slug) {
    const guard = await requireTenantAccess(slug);
    if (!guard.ok) return guard;
    return { ok: true as const, auth: guard.value.auth, tenantId: guard.value.tenant.id as string | null };
  }
  const guard = await requireAuth();
  if (!guard.ok) return guard;
  return { ok: true as const, auth: guard.value, tenantId: guard.value.tenantId };
}

// GET - Kunden abrufen (?slug=<mandant>)
export async function GET(request: NextRequest) {
  const scope = await resolveTenantScope(request.nextUrl.searchParams.get("slug"));
  if (!scope.ok) return scope.response;

  try {
    const customers = await prisma.customer.findMany({
      where: scope.tenantId ? { tenantId: scope.tenantId } : {},
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json(customers);
  } catch (error) {
    console.error("Fehler beim Abrufen der Kunden:", error);
    return NextResponse.json(
      { error: "Fehler beim Abrufen der Kunden" },
      { status: 500 }
    );
  }
}

// POST - Neuen Kunden erstellen (tenantSlug im Body)
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { firstName, lastName, email, phone, gender, notes, selectedAreas, totalPrice, tenantSlug } = body;

    const scope = await resolveTenantScope(typeof tenantSlug === "string" ? tenantSlug : null);
    if (!scope.ok) return scope.response;

    if (!firstName || !lastName) {
      return NextResponse.json(
        { error: "Vorname und Nachname sind erforderlich" },
        { status: 400 }
      );
    }

    const customer = await prisma.customer.create({
      data: {
        firstName,
        lastName,
        email: email || null,
        phone: phone || null,
        gender: gender || "Frau",
        notes: notes || null,
        selectedAreas: selectedAreas || null,
        totalPrice: totalPrice || null,
        tenantId: scope.tenantId,
      },
    });

    return NextResponse.json(customer, { status: 201 });
  } catch (error) {
    console.error("Fehler beim Erstellen des Kunden:", error);
    return NextResponse.json(
      { error: "Fehler beim Erstellen des Kunden" },
      { status: 500 }
    );
  }
}
