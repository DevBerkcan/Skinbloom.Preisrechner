import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSuperAdmin } from "@/lib/authz";
import { TEMPLATES } from "@/lib/templates";
import { demoSlug, resetDemoTenant } from "@/lib/tenantLifecycle";

export const dynamic = "force-dynamic";

/** Branchen mit Beispiel-Leistungen (für "Eigene Branche" gibt es keine Demo). */
const DEMO_INDUSTRIES = TEMPLATES.filter((t) => t.categories.length > 0);

export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const existing = await prisma.tenant.findMany({
    where: { slug: { in: DEMO_INDUSTRIES.map((t) => demoSlug(t.id)) } },
    select: { id: true, slug: true, isDemo: true, updatedAt: true, deletedAt: true },
  });
  return NextResponse.json(
    DEMO_INDUSTRIES.map((t) => {
      const tenant = existing.find((e) => e.slug === demoSlug(t.id));
      return {
        industry: t.id,
        label: t.label,
        slug: demoSlug(t.id),
        tenant: tenant ? { id: tenant.id, isDemo: tenant.isDemo, updatedAt: tenant.updatedAt, inTrash: Boolean(tenant.deletedAt) } : null,
      };
    })
  );
}

/** { industry } → Demo anlegen bzw. zurücksetzen (Kunden, Angebote, Anfragen und Änderungen gehen verloren). */
export async function POST(request: Request) {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  const body = (await request.json().catch(() => null)) as { industry?: unknown } | null;
  const industry = typeof body?.industry === "string" ? body.industry : "";
  if (!DEMO_INDUSTRIES.some((t) => t.id === industry)) return NextResponse.json({ error: "Unbekannte Branche" }, { status: 400 });
  const result = await resetDemoTenant(industry);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result, { status: result.created ? 201 : 200 });
}
