import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantAccess, requireTenantOwner } from "@/lib/authz";
import { limitError } from "@/lib/plans";
import { normalizeTierPrice } from "@/lib/pricing";
import { saveChanges, serviceInclude } from "@/lib/serviceBulk";
import { parseConditionInput, parsePricingFields, pricingOf, touchesPrice } from "@/lib/serviceFields";
import { validateConditions, type Condition } from "@/lib/conditions";
import { dimensionOf, dimensionValues } from "@/lib/terms";

type Params = { params: Promise<{ slug: string }> };

const notFound = (what: string) =>
  NextResponse.json({ error: `${what} nicht gefunden` }, { status: 404 });

/** Stellt sicher, dass die Leistungsart zum selben Mandanten gehört. */
async function serviceTypeBelongsTo(serviceTypeId: string, tenantId: string) {
  const type = await prisma.tenantServiceType.findFirst({
    where: { id: serviceTypeId, tenantId },
    select: { id: true },
  });
  return type !== null;
}

const badRequest = (error: string) => NextResponse.json({ error }, { status: 400 });

/** Wert der Dimension prüfen (z. B. "Frau" oder bei Mandanten ohne Dimension ""). */
function checkDimension(tenant: { dimensionLabel: string | null; dimensionOptions: string[] }, value: unknown): string | null {
  const allowed = dimensionValues(dimensionOf(tenant));
  if (typeof value !== "string" || !allowed.includes(value)) {
    const d = dimensionOf(tenant);
    return d ? `${d.label} muss einer der Werte ${d.options.join(", ")} sein` : "Dieser Mandant hat keine Auswahl-Dimension";
  }
  return null;
}

/**
 * Ersetzt die Bedingungen einer Leistung (Ausschlüsse in beide Richtungen) – nach Prüfung des
 * gesamten Regelwerks des Mandanten (keine unerfüllbaren Kombinationen).
 */
async function replaceConditions(tenantId: string, serviceId: string, raw: unknown): Promise<string | null> {
  const parsed = parseConditionInput(raw, serviceId, tenantId);
  if (!parsed.ok) return parsed.error;
  const [services, all] = await Promise.all([
    prisma.tenantService.findMany({ where: { tenantId }, select: { id: true, name: true, gender: true } }),
    prisma.serviceCondition.findMany({ where: { tenantId }, select: { kind: true, serviceId: true, targetId: true } }),
  ]);
  const replaced = (c: { kind: string; serviceId: string; targetId: string }) =>
    c.serviceId === serviceId || (c.kind === "excludes" && c.targetId === serviceId);
  const next = [...(all as Condition[]).filter((c) => !replaced(c)), ...parsed.value];
  const error = validateConditions(next, new Map(services.map((s) => [s.id, s])));
  if (error) return error;
  await prisma.$transaction([
    prisma.serviceCondition.deleteMany({
      where: { tenantId, OR: [{ serviceId }, { targetId: serviceId, kind: "excludes" }] },
    }),
    prisma.serviceCondition.createMany({ data: parsed.value }),
  ]);
  return null;
}

interface PackageInput {
  isPackage: boolean;
  sessions: number;
  itemIds: string[];
}

/**
 * Prüft Paket-Angaben. Enthaltene Leistungen müssen zum selben Mandanten und
 * Geschlecht gehören, dürfen selbst keine Pakete sein und nicht das Paket selbst.
 */
async function validatePackage(
  body: Record<string, unknown>,
  ctx: { tenantId: string; gender: string; selfId?: string }
): Promise<{ ok: true; value: PackageInput } | { ok: false; error: string }> {
  const isPackage = body.isPackage === true;
  if (!isPackage) return { ok: true, value: { isPackage: false, sessions: 1, itemIds: [] } };

  const sessions = body.sessions === undefined ? 1 : Number(body.sessions);
  if (!Number.isInteger(sessions) || sessions < 1 || sessions > 100) {
    return { ok: false, error: "Sitzungen müssen eine ganze Zahl zwischen 1 und 100 sein" };
  }
  const itemIds = Array.isArray(body.itemIds) ? [...new Set(body.itemIds.filter((x): x is string => typeof x === "string"))] : [];
  if (itemIds.length === 0) return { ok: false, error: "Ein Paket braucht mindestens eine enthaltene Leistung" };
  if (ctx.selfId && itemIds.includes(ctx.selfId)) return { ok: false, error: "Ein Paket kann sich nicht selbst enthalten" };

  const items = await prisma.tenantService.findMany({
    where: { id: { in: itemIds }, tenantId: ctx.tenantId },
    select: { id: true, gender: true, isPackage: true },
  });
  if (items.length !== itemIds.length) return { ok: false, error: "Enthaltene Leistung nicht gefunden" };
  if (items.some((i) => i.isPackage)) return { ok: false, error: "Pakete können keine Pakete enthalten" };
  if (items.some((i) => i.gender !== ctx.gender)) return { ok: false, error: "Enthaltene Leistungen müssen zur selben Auswahl gehören" };

  if (ctx.selfId) {
    const usedInPackage = await prisma.packageItem.count({ where: { serviceId: ctx.selfId } });
    if (usedInPackage > 0) return { ok: false, error: "Diese Leistung ist Teil eines Pakets und kann selbst kein Paket sein" };
  }
  return { ok: true, value: { isPackage, sessions, itemIds } };
}

export async function GET(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantAccess(slug);
  if (!guard.ok) return guard.response;

  const services = await prisma.tenantService.findMany({
    where: { tenantId: guard.value.tenant.id },
    include: serviceInclude,
    orderBy: [{ gender: "asc" }, { sortOrder: "asc" }],
  });

  return NextResponse.json(services);
}

export async function POST(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantOwner(slug);
  if (!guard.ok) return guard.response;
  const { tenant } = guard.value;

  const body = await request.json();
  const { gender, serviceTypeId, name, priceArea5, priceArea3, priceSingle, sortOrder, isActive } = body;

  if (gender === undefined || gender === null || !serviceTypeId || !name || priceSingle == null) {
    return NextResponse.json({ error: "Pflichtfelder fehlen" }, { status: 400 });
  }
  const dimError = checkDimension(tenant, gender);
  if (dimError) return badRequest(dimError);
  const planError = await limitError(tenant.id, "services");
  if (planError) return NextResponse.json({ error: planError }, { status: 403 });
  if (!(await serviceTypeBelongsTo(serviceTypeId, tenant.id))) {
    return notFound("Leistungsart");
  }
  const pkg = await validatePackage(body, { tenantId: tenant.id, gender });
  if (!pkg.ok) return badRequest(pkg.error);
  const pricing = parsePricingFields(body, pricingOf({}), pkg.value.isPackage);
  if (!pricing.ok) return badRequest(pricing.error);

  const service = await prisma.tenantService.create({
    data: {
      isPackage: pkg.value.isPackage,
      sessions: pkg.value.sessions,
      packageItems: { create: pkg.value.itemIds.map((serviceId) => ({ serviceId })) },
      tenantId: tenant.id,
      gender,
      serviceTypeId,
      name,
      priceArea5: normalizeTierPrice(priceArea5),
      priceArea3: normalizeTierPrice(priceArea3),
      priceSingle,
      sortOrder: sortOrder ?? 0,
      isActive: isActive ?? true,
      ...pricing.value,
    },
    include: serviceInclude,
  });
  if (body.conditions !== undefined) {
    const error = await replaceConditions(tenant.id, service.id, body.conditions);
    if (error) {
      await prisma.tenantService.delete({ where: { id: service.id } });
      return badRequest(error);
    }
  }

  return NextResponse.json(await prisma.tenantService.findUnique({ where: { id: service.id }, include: serviceInclude }), { status: 201 });
}

export async function PUT(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantOwner(slug);
  if (!guard.ok) return guard.response;
  const { tenant } = guard.value;

  const body = await request.json();
  const { id, gender, serviceTypeId, name, priceArea5, priceArea3, priceSingle, sortOrder, isActive } = body;

  if (!id) {
    return NextResponse.json({ error: "Service ID fehlt" }, { status: 400 });
  }
  const existing = await prisma.tenantService.findFirst({ where: { id, tenantId: tenant.id } });
  if (!existing) return notFound("Service");
  if (serviceTypeId && !(await serviceTypeBelongsTo(serviceTypeId, tenant.id))) {
    return notFound("Leistungsart");
  }
  // Paket-Angaben nur ändern, wenn mitgeschickt (ältere Clients bleiben kompatibel).
  const touchesPackage = body.isPackage !== undefined;
  const pkg = touchesPackage
    ? await validatePackage(body, { tenantId: tenant.id, gender: gender ?? existing.gender, selfId: id })
    : null;
  if (pkg && !pkg.ok) return badRequest(pkg.error);
  if (gender !== undefined && gender !== existing.gender) {
    const dimError = checkDimension(tenant, gender);
    if (dimError) return badRequest(dimError);
  }
  const pricing = parsePricingFields(body, pricingOf(existing), pkg?.ok ? pkg.value.isPackage : existing.isPackage);
  if (!pricing.ok) return badRequest(pricing.error);
  if (body.isExample !== undefined && body.isExample !== false) return badRequest("Beispielpreis kann nur bestätigt (false) werden");
  const priceData = {
    // Nicht mitgeschickte Staffelpreise bleiben unverändert (sonst würde ein Teil-Update sie löschen)
    priceArea5: priceArea5 === undefined ? undefined : normalizeTierPrice(priceArea5),
    priceArea3: priceArea3 === undefined ? undefined : normalizeTierPrice(priceArea3),
    priceSingle,
    ...pricing.value,
  };
  if (body.conditions !== undefined) {
    const error = await replaceConditions(tenant.id, id, body.conditions);
    if (error) return badRequest(error);
  }
  if (gender && gender !== existing.gender) {
    // Pakete dürfen nie Leistungen verschiedener Geschlechter mischen.
    const linked = await prisma.packageItem.count({
      where: touchesPackage ? { serviceId: id } : { OR: [{ packageId: id }, { serviceId: id }] },
    });
    if (linked > 0) return badRequest("Die Auswahl kann nicht geändert werden, solange die Leistung in einem Paket verknüpft ist");
  }

  const service = await prisma.tenantService.update({
    where: { id },
    data: {
      ...(pkg?.ok
        ? {
            isPackage: pkg.value.isPackage,
            sessions: pkg.value.sessions,
            packageItems: {
              deleteMany: {},
              create: pkg.value.itemIds.map((serviceId) => ({ serviceId })),
            },
          }
        : {}),
      gender,
      serviceTypeId,
      name,
      ...priceData,
      sortOrder,
      isActive,
      // Geänderter oder ausdrücklich bestätigter Preis ist kein Beispielpreis mehr
      ...(existing.isExample && (body.isExample === false || touchesPrice(priceData, existing)) ? { isExample: false } : {}),
    },
    include: serviceInclude,
  });

  return NextResponse.json(service);
}

export async function DELETE(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantOwner(slug);
  if (!guard.ok) return guard.response;

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ error: "Service ID fehlt" }, { status: 400 });
  }

  const { count } = await prisma.tenantService.deleteMany({
    where: { id, tenantId: guard.value.tenant.id },
  });
  if (count === 0) return notFound("Service");

  return NextResponse.json({ success: true });
}

/** Gesammeltes Speichern: mehrere Leistungen in einer Transaktion, Antwort mit Plausibilitätshinweisen. */
export async function PATCH(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantOwner(slug);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  const result = await saveChanges(guard.value.tenant.id, body?.changes);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.error === "Service nicht gefunden" ? 404 : 400 });
  }
  return NextResponse.json({ services: result.services, warnings: result.warnings });
}
