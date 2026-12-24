import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantAccess, requireTenantOwner } from "@/lib/authz";
import { NO_DIMENSION, dimensionOf, dimensionValues, parseDimension, parseTerms, vocabularyOf } from "@/lib/terms";

type Params = { params: Promise<{ slug: string }> };
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

/** Begriffe, Dimension und Staffelgrenzen samt Nutzung der Dimensionswerte. */
export async function GET(_request: Request, { params }: Params) {
  const guard = await requireTenantAccess((await params).slug);
  if (!guard.ok) return guard.response;
  const tenant = guard.value.tenant;
  const usage = await prisma.tenantService.groupBy({ by: ["gender"], where: { tenantId: tenant.id }, _count: { _all: true } });
  return NextResponse.json({
    industry: tenant.industry,
    vocabulary: vocabularyOf(tenant),
    usage: Object.fromEntries(usage.map((u) => [u.gender, u._count._all])),
  });
}

/**
 * Speichert Begriffe, Dimension und Staffelgrenzen.
 * `renames` ({ alt: neu }) benennt Dimensionswerte in Leistungen, Kunden und Anfragen um
 * (gespeicherte Angebote bleiben eingefroren). Werte, die noch Leistungen haben, lassen sich
 * nicht ersatzlos entfernen.
 */
export async function PUT(request: Request, { params }: Params) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const tenant = guard.value.tenant;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return bad("Ungültige Anfrage");

  const terms = parseTerms(body.terms ?? {});
  if (!terms.ok) return bad(terms.error);
  const dimension = parseDimension(body.dimension);
  if (!dimension.ok) return bad(dimension.error);
  const tiers = (body.tiers ?? { tier3At: tenant.tier3At, tier5At: tenant.tier5At }) as { tier3At?: unknown; tier5At?: unknown };
  const t3 = tiers.tier3At;
  const t5 = tiers.tier5At;
  if (!Number.isInteger(t3) || !Number.isInteger(t5) || (t3 as number) < 2 || (t5 as number) <= (t3 as number) || (t5 as number) > 100) {
    return bad("Staffelgrenzen: ganze Zahlen, erste ab 2, zweite größer als die erste (höchstens 100)");
  }

  const oldValues = dimensionValues(dimensionOf(tenant));
  const newValues = dimensionValues(dimension.value);
  const renamesRaw = body.renames ?? {};
  if (typeof renamesRaw !== "object" || Array.isArray(renamesRaw)) return bad("Umbenennungen ungültig");
  const renames = Object.entries(renamesRaw as Record<string, unknown>).filter(([from, to]) => from !== to);
  for (const [from, to] of renames) {
    if (!oldValues.includes(from) && from !== NO_DIMENSION) return bad(`„${from}“ ist kein bisheriger Wert`);
    if (typeof to !== "string" || !newValues.includes(to)) return bad(`„${String(to)}“ ist kein neuer Wert`);
  }

  // Nach den Umbenennungen dürfen keine Leistungen mit entfernten Werten übrig bleiben
  const usage = await prisma.tenantService.groupBy({ by: ["gender"], where: { tenantId: tenant.id }, _count: { _all: true } });
  const renamed = new Map(renames as [string, string][]);
  for (const u of usage) {
    const target = renamed.get(u.gender) ?? u.gender;
    if (!newValues.includes(target)) {
      const label = u.gender === NO_DIMENSION ? "ohne Auswahl" : `„${u.gender}“`;
      return bad(`${u._count._all} Leistung${u._count._all === 1 ? "" : "en"} ${label} – bitte einem neuen Wert zuordnen`, 409);
    }
  }

  await prisma.$transaction(async (tx) => {
    // Zweistufig umbenennen, damit Tausch (A→B, B→A) funktioniert
    // Zwischenwerte, die kein echter Dimensionswert sein können (Postgres erlaubt kein \u0000)
    const nonce = randomUUID();
    const temp = (i: number) => `<umbenennen ${nonce} ${i}>`;
    for (const [i, [from]] of renames.entries()) {
      await tx.tenantService.updateMany({ where: { tenantId: tenant.id, gender: from }, data: { gender: temp(i) } });
      await tx.customer.updateMany({ where: { tenantId: tenant.id, gender: from }, data: { gender: temp(i) } });
      await tx.lead.updateMany({ where: { tenantId: tenant.id, gender: from }, data: { gender: temp(i) } });
    }
    for (const [i, [, to]] of renames.entries()) {
      const value = to as string;
      await tx.tenantService.updateMany({ where: { tenantId: tenant.id, gender: temp(i) }, data: { gender: value } });
      await tx.customer.updateMany({ where: { tenantId: tenant.id, gender: temp(i) }, data: { gender: value } });
      await tx.lead.updateMany({ where: { tenantId: tenant.id, gender: temp(i) }, data: { gender: value || null } });
    }
    await tx.tenant.update({
      where: { id: tenant.id },
      data: {
        terms: { ...terms.value },
        dimensionLabel: dimension.value?.label ?? null,
        dimensionOptions: dimension.value?.options ?? [],
        tier3At: t3 as number,
        tier5At: t5 as number,
      },
    });
  });

  const fresh = await prisma.tenant.findUniqueOrThrow({ where: { id: tenant.id } });
  return NextResponse.json({ vocabulary: vocabularyOf(fresh) });
}
