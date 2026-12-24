import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantOwner } from "@/lib/authz";
import { isHexColor, validateLogo } from "@/lib/tenantValidation";
import { normalizeEmail } from "@/lib/accounts";

export const dynamic = "force-dynamic";

const TEXT_LIMIT = 200;

/** Logo, Farben und Kontaktdaten durch den Inhaber (Name und Slug ändert nur der Superadmin). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Anfrage ungültig" }, { status: 400 });
  const bad = (error: string) => NextResponse.json({ error }, { status: 400 });

  const data: Record<string, string | null> = {};
  if (body.logoUrl !== undefined) {
    const error = validateLogo(body.logoUrl);
    if (error) return bad(error);
    data.logoUrl = (body.logoUrl as string | null) || null;
  }
  for (const key of ["mainColor", "secondaryColor"] as const) {
    if (body[key] === undefined) continue;
    if (!isHexColor(body[key])) return bad("Farbe muss als #RRGGBB angegeben werden");
    data[key] = (body[key] as string).toLowerCase();
  }
  if (body.contactEmail !== undefined) {
    if (body.contactEmail === null || body.contactEmail === "") data.contactEmail = null;
    else {
      const email = normalizeEmail(body.contactEmail);
      if (!email) return bad("Ungültige E-Mail-Adresse");
      data.contactEmail = email;
    }
  }
  for (const key of ["contactPhone", "website"] as const) {
    if (body[key] === undefined) continue;
    const v = typeof body[key] === "string" ? (body[key] as string).trim() : "";
    if (v.length > TEXT_LIMIT) return bad("Eingabe ist zu lang");
    if (key === "website" && v && !/^https?:\/\/[^\s<>"]+$/i.test(v)) return bad("Website muss mit https:// beginnen");
    data[key] = v || null;
  }
  const t = await prisma.tenant.update({
    where: { id: guard.value.tenant.id },
    data,
    select: { logoUrl: true, mainColor: true, secondaryColor: true, contactEmail: true, contactPhone: true, website: true },
  });
  return NextResponse.json(t);
}
