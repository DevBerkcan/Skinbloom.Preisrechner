import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireTenantOwner } from "@/lib/authz";
import { setupState } from "@/lib/setup";
import { templateById } from "@/lib/templates";
import { canReplaceCatalog, rebuildFromTemplate } from "@/lib/tenantLifecycle";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ slug: string }> };
const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function GET(_request: NextRequest, { params }: Ctx) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  return NextResponse.json(await setupState(guard.value.tenant));
}

/**
 * { action: "industry", industry, exampleServices } – Branche wählen (ersetzt Begriffe und Leistungen;
 *   nur solange es keine eigenen Leistungen, Kunden, Angebote oder Anfragen gibt)
 * { action: "complete", publish } – Assistent abschließen, optional öffentlichen Rechner einschalten
 */
export async function POST(request: NextRequest, { params }: Ctx) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const { tenant } = guard.value;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;

  if (body?.action === "industry") {
    const template = templateById(body.industry);
    if (!template) return bad("Unbekannte Branche");
    if (!(await canReplaceCatalog(tenant.id))) {
      return bad("Die Branche lässt sich nur ändern, solange es keine eigenen Leistungen, Kunden, Angebote oder Anfragen gibt", 409);
    }
    const services = await rebuildFromTemplate(tenant.id, template, { examples: body.exampleServices !== false, withCustomerData: false });
    const updated = await prisma.tenant.findUniqueOrThrow({ where: { id: tenant.id } });
    return NextResponse.json({ services, state: await setupState(updated) });
  }

  if (body?.action === "complete") {
    const publish = body.publish === true;
    if (publish) {
      const state = await setupState(tenant);
      if (!state.canPublish) {
        const missing = state.checks.filter((c) => c.required && !c.ok).map((c) => c.text);
        return bad(`Veröffentlichen noch nicht möglich: ${missing.join("; ")}`, 409);
      }
    }
    const updated = await prisma.tenant.update({
      where: { id: tenant.id },
      data: { setupCompletedAt: tenant.setupCompletedAt ?? new Date(), ...(publish ? { publicEnabled: true } : {}) },
    });
    return NextResponse.json(await setupState(updated));
  }

  return bad("Unbekannte Aktion");
}
