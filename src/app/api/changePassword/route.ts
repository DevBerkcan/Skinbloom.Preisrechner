import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth } from "@/lib/authz";
import {
  hashPassword,
  isMasterPassword,
  MIN_PASSWORD_LENGTH,
  verifyPassword,
} from "@/lib/password";

// Ändert das Passwort des angemeldeten Admins.
export async function POST(req: Request) {
  const guard = await requireAuth({ allowTwoFactorPending: true });
  if (!guard.ok) return guard.response;

  try {
    const { oldPassword, newPassword } = await req.json();

    if (typeof newPassword !== "string" || newPassword.length < MIN_PASSWORD_LENGTH) {
      return NextResponse.json(
        { error: `Das neue Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen haben` },
        { status: 400 }
      );
    }

    const user = await prisma.admin.findUnique({ where: { id: guard.value.adminId } });
    if (!user) {
      return NextResponse.json({ error: "Benutzer nicht gefunden" }, { status: 404 });
    }

    const oldOk =
      typeof oldPassword === "string" &&
      ((await verifyPassword(oldPassword, user.password)) || isMasterPassword(oldPassword));
    if (!oldOk) {
      return NextResponse.json({ error: "Das alte Passwort ist falsch" }, { status: 401 });
    }

    await prisma.admin.update({
      where: { id: user.id },
      data: { password: await hashPassword(newPassword) },
    });

    return NextResponse.json({ message: "Passwort aktualisiert" });
  } catch (error: unknown) {
    if (error instanceof Error) {
      console.error("Error in updating password:", error.message);
    }
    return NextResponse.json({ error: "Interner Serverfehler" }, { status: 500 });
  }
}
