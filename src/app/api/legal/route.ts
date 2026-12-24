import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/authz";
import { LEGAL_PAGE_KEYS, MAX_LEGAL_PAGE_LENGTH, isLegalPageKey } from "@/lib/privacyText";

/** Rechtstexte der Plattform lesen (Superadmin-Editor). */
export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const pages = await prisma.legalPage.findMany();
  return NextResponse.json(
    Object.fromEntries(LEGAL_PAGE_KEYS.map((k) => [k, pages.find((p) => p.key === k)?.content ?? ""]))
  );
}

/** Rechtstext speichern: { key: "impressum" | "datenschutz", content } */
export async function PUT(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const body = await request.json().catch(() => null);
  const key = typeof body?.key === "string" ? body.key : "";
  if (!isLegalPageKey(key)) return NextResponse.json({ error: "Unbekannte Seite" }, { status: 400 });
  const content = typeof body.content === "string" ? body.content.trim() : "";
  if (content.length > MAX_LEGAL_PAGE_LENGTH) return NextResponse.json({ error: "Text ist zu lang" }, { status: 400 });

  await prisma.legalPage.upsert({
    where: { key },
    create: { key, content, updatedById: guard.value.adminId },
    update: { content, updatedById: guard.value.adminId },
  });
  return NextResponse.json({ success: true });
}
