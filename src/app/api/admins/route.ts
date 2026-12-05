import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/authz";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/password";

const adminSelect = {
  id: true,
  username: true,
  tenantId: true,
  updateAt: true,
  // Passwort wird NICHT zurueckgegeben
} as const;

const passwordTooShort = () =>
  NextResponse.json(
    { error: `Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen haben` },
    { status: 400 }
  );

async function usernameTaken(username: string, exceptId?: string) {
  const existing = await prisma.admin.findFirst({
    where: { username, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
  });
  return existing !== null;
}

// GET - Alle Admins laden (optional mit tenantId Filter)
export async function GET(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const tenantId = searchParams.get("tenantId");

    const admins = await prisma.admin.findMany({
      where: tenantId ? { tenantId } : {},
      select: adminSelect,
      orderBy: { username: "asc" },
    });

    return NextResponse.json(admins);
  } catch (error) {
    console.error("Fehler beim Abrufen der Admins:", error);
    return NextResponse.json(
      { error: "Fehler beim Abrufen der Admins" },
      { status: 500 }
    );
  }
}

// POST - Neuen Admin erstellen
export async function POST(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const { username, password, tenantId } = body;

    if (!username || !password) {
      return NextResponse.json(
        { error: "Benutzername und Passwort sind Pflichtfelder" },
        { status: 400 }
      );
    }
    if (String(password).length < MIN_PASSWORD_LENGTH) return passwordTooShort();
    if (await usernameTaken(username)) {
      return NextResponse.json(
        { error: "Dieser Benutzername ist bereits vergeben" },
        { status: 409 }
      );
    }

    const admin = await prisma.admin.create({
      data: {
        username,
        password: await hashPassword(password),
        tenantId: tenantId || null,
      },
      select: adminSelect,
    });

    return NextResponse.json(admin, { status: 201 });
  } catch (error) {
    console.error("Fehler beim Erstellen des Admins:", error);
    return NextResponse.json(
      { error: "Fehler beim Erstellen des Admins" },
      { status: 500 }
    );
  }
}

// PUT - Admin aktualisieren
export async function PUT(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const { id, username, password, tenantId } = body;

    if (!id) {
      return NextResponse.json(
        { error: "Admin ID fehlt" },
        { status: 400 }
      );
    }

    const updateData: Record<string, unknown> = {};
    if (username !== undefined) {
      if (await usernameTaken(username, id)) {
        return NextResponse.json(
          { error: "Dieser Benutzername ist bereits vergeben" },
          { status: 409 }
        );
      }
      updateData.username = username;
    }
    if (password !== undefined && password !== "") {
      if (String(password).length < MIN_PASSWORD_LENGTH) return passwordTooShort();
      updateData.password = await hashPassword(password);
    }
    if (tenantId !== undefined) {
      // Verhindert, dass man sich selbst die Superadmin-Rechte entzieht.
      if (id === guard.value.adminId && tenantId) {
        return NextResponse.json(
          { error: "Du kannst dich nicht selbst einem Mandanten zuordnen" },
          { status: 400 }
        );
      }
      updateData.tenantId = tenantId || null;
    }

    const admin = await prisma.admin.update({
      where: { id },
      data: updateData,
      select: adminSelect,
    });

    return NextResponse.json(admin);
  } catch (error) {
    console.error("Fehler beim Aktualisieren des Admins:", error);
    return NextResponse.json(
      { error: "Fehler beim Aktualisieren des Admins" },
      { status: 500 }
    );
  }
}

// DELETE - Admin loeschen
export async function DELETE(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Admin ID fehlt" },
        { status: 400 }
      );
    }
    if (id === guard.value.adminId) {
      return NextResponse.json(
        { error: "Du kannst deinen eigenen Zugang nicht löschen" },
        { status: 400 }
      );
    }

    await prisma.admin.delete({ where: { id } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Fehler beim Loeschen des Admins:", error);
    return NextResponse.json(
      { error: "Fehler beim Loeschen des Admins" },
      { status: 500 }
    );
  }
}
