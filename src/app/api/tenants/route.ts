import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/authz";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/password";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Pfade, die von der App selbst belegt sind und nicht als Mandanten-Slug dienen dürfen.
const RESERVED_SLUGS = new Set(["admin", "api", "login", "brand", "assets", "_next", "favicon.ico"]);

function validateSlug(slug: unknown): string | null {
  if (typeof slug !== "string" || !SLUG_PATTERN.test(slug)) {
    return "Slug darf nur Kleinbuchstaben, Ziffern und Bindestriche enthalten";
  }
  if (RESERVED_SLUGS.has(slug)) return "Dieser Slug ist reserviert";
  return null;
}

const MAX_LOGO_LENGTH = 1_000_000; // ~750 KB Bild als data:-URL

function validateLogo(logoUrl: unknown): string | null {
  if (logoUrl === undefined || logoUrl === null || logoUrl === "") return null;
  if (typeof logoUrl !== "string") return "Ungültiges Logo";
  if (logoUrl.length > MAX_LOGO_LENGTH) return "Logo ist zu groß";
  if (!/^(data:image\/(png|jpeg|webp|svg\+xml);base64,|https:\/\/|\/)/.test(logoUrl)) {
    return "Logo muss ein hochgeladenes Bild oder eine https-Adresse sein";
  }
  return null;
}

/** Kopiert Leistungsarten und Leistungen eines Mandanten auf einen anderen. */
async function copyServices(fromTenantId: string, toTenantId: string) {
  const types = await prisma.tenantServiceType.findMany({
    where: { tenantId: fromTenantId },
    include: { services: true },
  });
  for (const type of types) {
    await prisma.tenantServiceType.create({
      data: {
        tenantId: toTenantId,
        name: type.name,
        sortOrder: type.sortOrder,
        isActive: type.isActive,
        services: {
          create: type.services.map((s) => ({
            tenantId: toTenantId,
            gender: s.gender,
            name: s.name,
            priceArea5: s.priceArea5,
            priceArea3: s.priceArea3,
            priceSingle: s.priceSingle,
            sortOrder: s.sortOrder,
            isActive: s.isActive,
          })),
        },
      },
    });
  }
}

export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    const tenants = await prisma.tenant.findMany({
      orderBy: { name: "asc" },
      include: {
        _count: {
          select: { services: true, customers: true, admins: true },
        },
      },
    });

    return NextResponse.json(tenants);
  } catch (error) {
    console.error("Fehler beim Abrufen der Tenants:", error);
    return NextResponse.json(
      { error: "Fehler beim Abrufen der Tenants" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const {
      name,
      slug,
      logoUrl,
      mainColor,
      secondaryColor,
      contactEmail,
      contactPhone,
      website,
      adminUsername,
      adminPassword,
      copyFromTenantId,
    } = body;

    if (!name || !slug) {
      return NextResponse.json(
        { error: "Name und Slug sind Pflichtfelder" },
        { status: 400 }
      );
    }
    const inputError = validateSlug(slug) ?? validateLogo(logoUrl);
    if (inputError) {
      return NextResponse.json({ error: inputError }, { status: 400 });
    }
    if (copyFromTenantId) {
      const source = await prisma.tenant.findUnique({ where: { id: copyFromTenantId } });
      if (!source) {
        return NextResponse.json({ error: "Vorlage nicht gefunden" }, { status: 400 });
      }
    }

    if (adminUsername || adminPassword) {
      if (!adminUsername || !adminPassword) {
        return NextResponse.json(
          { error: "Für den Admin bitte Benutzername und Passwort angeben" },
          { status: 400 }
        );
      }
      if (String(adminPassword).length < MIN_PASSWORD_LENGTH) {
        return NextResponse.json(
          { error: `Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen haben` },
          { status: 400 }
        );
      }
      const taken = await prisma.admin.findFirst({ where: { username: adminUsername } });
      if (taken) {
        return NextResponse.json(
          { error: "Dieser Benutzername ist bereits vergeben" },
          { status: 409 }
        );
      }
    }

    const existing = await prisma.tenant.findUnique({ where: { slug } });
    if (existing) {
      return NextResponse.json(
        { error: "Dieser Slug wird bereits verwendet" },
        { status: 409 }
      );
    }

    const tenant = await prisma.tenant.create({
      data: {
        name,
        slug,
        logoUrl: logoUrl || null,
        mainColor: mainColor || "#059669",
        secondaryColor: secondaryColor || "#D4A574",
        contactEmail: contactEmail || null,
        contactPhone: contactPhone || null,
        website: website || null,
        isActive: true,
      },
    });

    if (copyFromTenantId) {
      await copyServices(copyFromTenantId, tenant.id);
    }

    if (adminUsername && adminPassword) {
      await prisma.admin.create({
        data: {
          username: adminUsername,
          password: await hashPassword(adminPassword),
          tenantId: tenant.id,
        },
      });
    }

    const result = await prisma.tenant.findUnique({
      where: { id: tenant.id },
      include: {
        _count: {
          select: { services: true, customers: true, admins: true },
        },
      },
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    console.error("Fehler beim Erstellen des Tenants:", error);
    return NextResponse.json(
      { error: "Fehler beim Erstellen des Tenants" },
      { status: 500 }
    );
  }
}

const EDITABLE_FIELDS = [
  "name",
  "slug",
  "logoUrl",
  "mainColor",
  "secondaryColor",
  "contactEmail",
  "contactPhone",
  "website",
  "isActive",
] as const;

export async function PUT(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const { id } = body;

    if (!id) {
      return NextResponse.json({ error: "Tenant ID fehlt" }, { status: 400 });
    }

    // Nur bekannte Felder übernehmen (kein id/createdAt o. Ä. aus dem Request).
    const updateData: Record<string, unknown> = {};
    for (const field of EDITABLE_FIELDS) {
      if (body[field] !== undefined) updateData[field] = body[field];
    }

    const logoError = validateLogo(updateData.logoUrl);
    if (logoError) {
      return NextResponse.json({ error: logoError }, { status: 400 });
    }

    if (updateData.slug !== undefined) {
      const slugError = validateSlug(updateData.slug);
      if (slugError) {
        return NextResponse.json({ error: slugError }, { status: 400 });
      }
      const existing = await prisma.tenant.findFirst({
        where: { slug: updateData.slug as string, NOT: { id } },
      });
      if (existing) {
        return NextResponse.json(
          { error: "Dieser Slug wird bereits verwendet" },
          { status: 409 }
        );
      }
    }

    const tenant = await prisma.tenant.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json(tenant);
  } catch (error) {
    console.error("Fehler beim Aktualisieren des Tenants:", error);
    return NextResponse.json(
      { error: "Fehler beim Aktualisieren des Tenants" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Tenant ID fehlt" }, { status: 400 });
    }

    await prisma.$transaction([
      prisma.admin.deleteMany({ where: { tenantId: id } }),
      prisma.customer.deleteMany({ where: { tenantId: id } }),
      prisma.tenant.delete({ where: { id } }),
    ]);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Fehler beim Loeschen des Tenants:", error);
    return NextResponse.json(
      { error: "Fehler beim Loeschen des Tenants" },
      { status: 500 }
    );
  }
}
