import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { isRole, requireSuperAdmin } from "@/lib/authz";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/password";
import { inviteMember, normalizeEmail, resendInvite } from "@/lib/accounts";
import { limitError } from "@/lib/plans";

const adminSelect = {
  id: true,
  username: true,
  tenantId: true,
  updateAt: true,
  role: true,
  email: true,
  invitedAt: true,
  lastLoginAt: true,
  totpEnabledAt: true,
  // Passwort und 2FA-Geheimnis werden NICHT zurückgegeben
} as const;

/** E-Mail aus dem Request: undefined = nicht ändern, null = entfernen; false = ungültig */
function emailField(raw: unknown): string | null | undefined | false {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  return normalizeEmail(raw) ?? false;
}

async function emailTaken(email: string, exceptId?: string) {
  const existing = await prisma.admin.findFirst({ where: { email, ...(exceptId ? { NOT: { id: exceptId } } : {}) } });
  return existing !== null;
}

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
    const role = body.role === undefined ? "owner" : body.role;
    if (!isRole(role)) return NextResponse.json({ error: "Rolle muss owner oder staff sein" }, { status: 400 });
    const email = emailField(body.email);
    if (email === false) return NextResponse.json({ error: "Ungültige E-Mail-Adresse" }, { status: 400 });
    if (tenantId) {
      const planError = await limitError(tenantId, "team");
      if (planError) return NextResponse.json({ error: planError }, { status: 403 });
    }

    // Einladung per E-Mail statt Passwort
    if (body.invite === true) {
      if (!email) return NextResponse.json({ error: "Für eine Einladung bitte eine E-Mail-Adresse angeben" }, { status: 400 });
      const result = await inviteMember({ tenantId: tenantId || null, email, role, invitedBy: guard.value.username, origin: new URL(request.url).origin });
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json(result, { status: 201 });
    }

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
    if (email && (await emailTaken(email))) {
      return NextResponse.json({ error: "Diese E-Mail-Adresse ist bereits vergeben" }, { status: 409 });
    }

    const admin = await prisma.admin.create({
      data: {
        username,
        password: await hashPassword(password),
        tenantId: tenantId || null,
        role,
        email: email ?? null,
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

    if (body.resendInvite === true) {
      const result = await resendInvite(id, guard.value.username, new URL(request.url).origin);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json(result);
    }

    const updateData: Record<string, unknown> = {};
    let endSessions = false;
    if (body.role !== undefined) {
      if (!isRole(body.role)) return NextResponse.json({ error: "Rolle muss owner oder staff sein" }, { status: 400 });
      updateData.role = body.role;
      endSessions = true;
    }
    const email = emailField(body.email);
    if (email === false) return NextResponse.json({ error: "Ungültige E-Mail-Adresse" }, { status: 400 });
    if (email !== undefined) {
      if (email && (await emailTaken(email, id))) {
        return NextResponse.json({ error: "Diese E-Mail-Adresse ist bereits vergeben" }, { status: 409 });
      }
      updateData.email = email;
    }
    // Notfall: 2FA eines anderen Superadmins zurücksetzen (z. B. Telefon verloren)
    if (body.resetTwoFactor === true) {
      if (id === guard.value.adminId) {
        return NextResponse.json({ error: "Die eigene Zwei-Faktor-Anmeldung bitte unter Konto → Sicherheit ändern" }, { status: 400 });
      }
      Object.assign(updateData, { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] });
      endSessions = true;
    }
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
      updateData.invitedAt = null;
      updateData.failedLogins = 0;
      updateData.lockedUntil = null;
      endSessions = true;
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
      endSessions = true;
    }
    // Andere Zugänge: bestehende Sitzungen beenden (die eigene bleibt bestehen)
    if (endSessions && id !== guard.value.adminId) updateData.sessionVersion = { increment: 1 };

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

// DELETE - Admin löschen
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
    console.error("Fehler beim Löschen des Admins:", error);
    return NextResponse.json(
      { error: "Fehler beim Löschen des Admins" },
      { status: 500 }
    );
  }
}
