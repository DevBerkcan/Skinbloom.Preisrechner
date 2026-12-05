import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { canAccessTenant, requireAuth } from "@/lib/authz";

type Params = { params: Promise<{ id: string }> };

const notFound = () => NextResponse.json({ error: "Kunde nicht gefunden" }, { status: 404 });

/** Lädt den Kunden nur, wenn der angemeldete Admin ihn sehen darf. */
async function loadOwnCustomer(params: Params["params"]) {
  const guard = await requireAuth();
  if (!guard.ok) return { ok: false as const, response: guard.response };

  const { id } = await params;
  const customer = await prisma.customer.findUnique({ where: { id } });
  // Fremde Kunden wie nicht vorhandene behandeln, um nichts preiszugeben.
  if (!customer || !canAccessTenant(guard.value, customer.tenantId)) {
    return { ok: false as const, response: notFound() };
  }
  return { ok: true as const, customer };
}

// GET - Einzelnen Kunden abrufen
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const result = await loadOwnCustomer(params);
    if (!result.ok) return result.response;
    return NextResponse.json(result.customer);
  } catch (error) {
    console.error("Fehler beim Abrufen des Kunden:", error);
    return NextResponse.json(
      { error: "Fehler beim Abrufen des Kunden" },
      { status: 500 }
    );
  }
}

// PUT - Kunden aktualisieren
export async function PUT(request: NextRequest, { params }: Params) {
  try {
    const result = await loadOwnCustomer(params);
    if (!result.ok) return result.response;

    const body = await request.json();
    const { firstName, lastName, email, phone, gender, notes, selectedAreas, totalPrice } = body;

    const customer = await prisma.customer.update({
      where: { id: result.customer.id },
      data: {
        firstName,
        lastName,
        email: email || null,
        phone: phone || null,
        gender: gender || "Frau",
        notes: notes || null,
        selectedAreas: selectedAreas || null,
        totalPrice: totalPrice || null,
      },
    });

    return NextResponse.json(customer);
  } catch (error) {
    console.error("Fehler beim Aktualisieren des Kunden:", error);
    return NextResponse.json(
      { error: "Fehler beim Aktualisieren des Kunden" },
      { status: 500 }
    );
  }
}

// DELETE - Kunden löschen
export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const result = await loadOwnCustomer(params);
    if (!result.ok) return result.response;

    await prisma.customer.delete({ where: { id: result.customer.id } });

    return NextResponse.json({ message: "Kunde gelöscht" });
  } catch (error) {
    console.error("Fehler beim Löschen des Kunden:", error);
    return NextResponse.json(
      { error: "Fehler beim Löschen des Kunden" },
      { status: 500 }
    );
  }
}
