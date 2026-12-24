import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/authz";
import { FinancingRow, LIMITS, financingProblems } from "@/lib/financing";

type Params = { params: Promise<{ slug: string }> };

const EMPTY: FinancingRow = {
  enabled: false,
  provider: null,
  url: null,
  minAmountCents: null,
  termsMonths: [],
  nominalRateBp: null,
  effectiveRateBp: null,
  legalText: null,
};

const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : null);

/** Übernimmt nur bekannte Felder in der richtigen Form; Unbrauchbares wird zu null. */
function sanitize(body: Record<string, unknown>): FinancingRow {
  const terms = Array.isArray(body.termsMonths)
    ? body.termsMonths.filter((t): t is number => typeof t === "number" && Number.isInteger(t))
    : [];
  return {
    enabled: body.enabled === true,
    provider: str(body.provider, LIMITS.providerMax + 1),
    url: str(body.url, 500),
    minAmountCents: int(body.minAmountCents),
    termsMonths: [...new Set(terms)].sort((a, b) => a - b),
    nominalRateBp: int(body.nominalRateBp),
    effectiveRateBp: int(body.effectiveRateBp),
    legalText: str(body.legalText, LIMITS.legalTextMax + 1),
  };
}

async function tenantBySlug(slug: string) {
  return prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
}

/** Finanzierung pflegen darf nur der Superadmin (Rechtstexte und Konditionen). */
export async function GET(_request: Request, { params }: Params) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const tenant = await tenantBySlug((await params).slug);
  if (!tenant) return NextResponse.json({ error: "Mandant nicht gefunden" }, { status: 404 });

  const row = await prisma.tenantFinancing.findUnique({ where: { tenantId: tenant.id } });
  const value: FinancingRow = row ?? EMPTY;
  return NextResponse.json({ ...value, problems: financingProblems(value) });
}

export async function PUT(request: Request, { params }: Params) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const tenant = await tenantBySlug((await params).slug);
  if (!tenant) return NextResponse.json({ error: "Mandant nicht gefunden" }, { status: 404 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Ungültige Anfrage" }, { status: 400 });

  const data = sanitize(body);
  const problems = financingProblems(data);
  if (data.enabled && problems.length > 0) {
    return NextResponse.json(
      { error: "Finanzierung kann erst eingeschaltet werden, wenn alle Angaben vollständig sind", problems },
      { status: 400 }
    );
  }

  const saved = await prisma.tenantFinancing.upsert({
    where: { tenantId: tenant.id },
    create: { tenantId: tenant.id, ...data, updatedById: guard.value.adminId },
    update: { ...data, updatedById: guard.value.adminId },
  });
  const { tenantId: _t, updatedAt: _u, updatedById: _b, ...value } = saved;
  return NextResponse.json({ ...value, problems });
}
