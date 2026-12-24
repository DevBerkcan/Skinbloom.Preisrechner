import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/authz";
import { hashPassword, MIN_PASSWORD_LENGTH } from "@/lib/password";
import { MAX_PRIVACY_NOTICE_LENGTH, RETENTION_MAX_MONTHS, RETENTION_MIN_MONTHS } from "@/lib/privacy";
import { templateById } from "@/lib/templates";
import { createTemplateServices, templateTenantFields } from "@/lib/templateApply";
import type { Prisma } from "@prisma/client";
import { isHexColor, validateLogo, validateSlug } from "@/lib/tenantValidation";
import { isPlanKey } from "@/lib/plans";
import { isValidDiscountLimit } from "@/lib/discountLimit";
import { confirmsName, softDeleteTenant } from "@/lib/tenantLifecycle";

/** Kopiert Leistungsarten, Leistungen, Paket-Inhalte und Bedingungen eines Mandanten auf einen anderen. */
async function copyServices(fromTenantId: string, toTenantId: string) {
  const types = await prisma.tenantServiceType.findMany({
    where: { tenantId: fromTenantId },
    include: { services: { include: { packageItems: { select: { serviceId: true } } } } },
  });
  const newIdFor = new Map<string, string>();
  const packages: { oldId: string; itemIds: string[] }[] = [];

  for (const type of types) {
    const newType = await prisma.tenantServiceType.create({
      data: { tenantId: toTenantId, name: type.name, sortOrder: type.sortOrder, isActive: type.isActive },
    });
    for (const s of type.services) {
      const created = await prisma.tenantService.create({
        data: {
          tenantId: toTenantId,
          serviceTypeId: newType.id,
          gender: s.gender,
          name: s.name,
          priceArea5: s.priceArea5,
          priceArea3: s.priceArea3,
          priceSingle: s.priceSingle,
          sortOrder: s.sortOrder,
          isActive: s.isActive,
          isPackage: s.isPackage,
          sessions: s.sessions,
          priceType: s.priceType,
          unit: s.unit,
          quantityMin: s.quantityMin,
          quantityMax: s.quantityMax,
          quantityStep: s.quantityStep,
          surchargePercent: s.surchargePercent,
          minPrice: s.minPrice,
          recurringInterval: s.recurringInterval,
          priceFrom: s.priceFrom,
          isExample: s.isExample,
        },
      });
      newIdFor.set(s.id, created.id);
      if (s.isPackage) packages.push({ oldId: s.id, itemIds: s.packageItems.map((i) => i.serviceId) });
    }
  }

  const links = packages.flatMap((p) =>
    p.itemIds
      .filter((id) => newIdFor.has(id))
      .map((id) => ({ packageId: newIdFor.get(p.oldId)!, serviceId: newIdFor.get(id)! }))
  );
  if (links.length > 0) await prisma.packageItem.createMany({ data: links });

  const conditions = await prisma.serviceCondition.findMany({ where: { tenantId: fromTenantId } });
  const copied = conditions
    .filter((c) => newIdFor.has(c.serviceId) && newIdFor.has(c.targetId))
    .map((c) => ({ tenantId: toTenantId, kind: c.kind, serviceId: newIdFor.get(c.serviceId)!, targetId: newIdFor.get(c.targetId)! }));
  if (copied.length > 0) await prisma.serviceCondition.createMany({ data: copied });
}

export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    // Mandanten im Papierkorb listet /api/platform/trash
    const tenants = await prisma.tenant.findMany({
      where: { deletedAt: null },
      orderBy: [{ isDemo: "asc" }, { name: "asc" }],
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
      industry,
      exampleServices,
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
    const template = industry === undefined || industry === null || industry === "" ? null : templateById(industry);
    if (industry && !template) {
      return NextResponse.json({ error: "Unbekannte Branche" }, { status: 400 });
    }
    let source: Awaited<ReturnType<typeof prisma.tenant.findUnique>> = null;
    if (copyFromTenantId) {
      source = await prisma.tenant.findUnique({ where: { id: copyFromTenantId } });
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
        // Begriffe & Co.: von der kopierten Vorlage, sonst aus der Branchenvorlage, sonst Standard (Beauty)
        ...(source
          ? {
              industry: source.industry,
              terms: (source.terms ?? undefined) as Prisma.InputJsonValue | undefined,
              dimensionLabel: source.dimensionLabel,
              dimensionOptions: source.dimensionOptions,
              tier3At: source.tier3At,
              tier5At: source.tier5At,
            }
          : template
            ? templateTenantFields(template)
            : {}),
      },
    });

    if (copyFromTenantId) {
      await copyServices(copyFromTenantId, tenant.id);
    } else if (template && exampleServices !== false) {
      await prisma.$transaction((tx) => createTemplateServices(tx, tenant.id, template), { timeout: 30_000 });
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
  "healthFieldEnabled",
  "privacyNotice",
  "retentionMonths",
  "plan",
  "maxDiscountStaff",
  "maxDiscountOwner",
] as const;

/** Datenschutz-Einstellungen prüfen und vereinheitlichen; liefert Fehlertext oder null. */
function normalizePrivacyFields(data: Record<string, unknown>): string | null {
  if (data.healthFieldEnabled !== undefined && typeof data.healthFieldEnabled !== "boolean") {
    return "Ungültiger Wert für Gesundheitsangaben";
  }
  if (data.privacyNotice !== undefined) {
    const v = typeof data.privacyNotice === "string" ? data.privacyNotice.trim() : "";
    if (v.length > MAX_PRIVACY_NOTICE_LENGTH) return "Datenschutzhinweis ist zu lang";
    data.privacyNotice = v || null;
  }
  if (data.retentionMonths !== undefined) {
    const v = data.retentionMonths;
    if (v === null || v === "") data.retentionMonths = null;
    else if (!Number.isInteger(v) || (v as number) < RETENTION_MIN_MONTHS || (v as number) > RETENTION_MAX_MONTHS) {
      return `Löschfrist muss zwischen ${RETENTION_MIN_MONTHS} und ${RETENTION_MAX_MONTHS} Monaten liegen (leer = aus)`;
    }
  }
  return null;
}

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

    const current = await prisma.tenant.findUnique({ where: { id }, select: { deletedAt: true } });
    if (!current) return NextResponse.json({ error: "Tenant nicht gefunden" }, { status: 404 });
    if (current.deletedAt) {
      return NextResponse.json({ error: "Mandant liegt im Papierkorb – bitte zuerst wiederherstellen" }, { status: 409 });
    }
    if (updateData.plan !== undefined && !isPlanKey(updateData.plan)) {
      return NextResponse.json({ error: "Unbekannter Tarif" }, { status: 400 });
    }
    for (const key of ["maxDiscountStaff", "maxDiscountOwner"] as const) {
      if (updateData[key] === "") updateData[key] = null;
      if (updateData[key] !== undefined && !isValidDiscountLimit(updateData[key])) {
        return NextResponse.json({ error: "Höchstrabatt muss zwischen 0 und 100 % liegen (leer = ohne Grenze)" }, { status: 400 });
      }
    }
    for (const key of ["mainColor", "secondaryColor"] as const) {
      if (updateData[key] !== undefined && !isHexColor(updateData[key])) {
        return NextResponse.json({ error: "Farbe muss als #RRGGBB angegeben werden" }, { status: 400 });
      }
    }

    const privacyError = normalizePrivacyFields(updateData);
    if (privacyError) {
      return NextResponse.json({ error: privacyError }, { status: 400 });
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

/**
 * Mandant in den Papierkorb legen (Soft-Delete). Nur mit exakt eingetipptem Namen (`confirmName`).
 * Endgültig gelöscht wird nach der Frist durch den Zeitplan oder im Papierkorb.
 */
export async function DELETE(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    const body = (await request.json().catch(() => ({}))) as { confirmName?: unknown };

    if (!id) {
      return NextResponse.json({ error: "Tenant ID fehlt" }, { status: 400 });
    }
    const tenant = await prisma.tenant.findUnique({ where: { id }, select: { name: true, deletedAt: true } });
    if (!tenant) return NextResponse.json({ error: "Tenant nicht gefunden" }, { status: 404 });
    if (tenant.deletedAt) return NextResponse.json({ error: "Mandant liegt bereits im Papierkorb" }, { status: 409 });
    if (!confirmsName(body.confirmName, tenant.name)) {
      return NextResponse.json({ error: "Bitte den Namen des Mandanten exakt eintippen" }, { status: 400 });
    }

    const deleted = await softDeleteTenant(id);
    return NextResponse.json({ success: true, deletedAt: deleted?.deletedAt, purgeAfter: deleted?.purgeAfter });
  } catch (error) {
    console.error("Fehler beim Löschen des Tenants:", error);
    return NextResponse.json(
      { error: "Fehler beim Löschen des Tenants" },
      { status: 500 }
    );
  }
}
