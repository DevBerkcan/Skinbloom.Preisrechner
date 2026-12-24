import { NextRequest, NextResponse } from "next/server";
import type { Tenant } from "@prisma/client";
import prisma from "@/lib/prisma";
import { requireTenantOwner } from "@/lib/authz";
import { parseOrigins } from "@/lib/embed";
import { MAX_VALIDITY_DAYS, MIN_VALIDITY_DAYS } from "@/lib/offers";
import { isPriceMode } from "@/lib/publicCalc";
import { settingsDto } from "@/lib/publicSettings";
import { newWebhookSecret, validateWebhookUrl } from "@/lib/webhook";
import { featureError } from "@/lib/plans";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ slug: string }> };

export async function GET(_request: NextRequest, { params }: Ctx) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const deliveries = await prisma.webhookDelivery.findMany({
    where: { tenantId: guard.value.tenant.id },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: { event: true, ok: true, statusCode: true, error: true, durationMs: true, createdAt: true },
  });
  const exampleCount = await prisma.tenantService.count({ where: { tenantId: guard.value.tenant.id, isActive: true, isExample: true } });
  return NextResponse.json({ ...settingsDto(guard.value.tenant), deliveries, exampleCount });
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const { tenant } = guard.value;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "Anfrage ungültig" }, { status: 400 });

  const data: Partial<Pick<Tenant, "publicEnabled" | "publicPriceMode" | "embedOrigins" | "offerValidityDays" | "webhookUrl" | "webhookSecret">> = {};
  if (body.publicEnabled !== undefined) {
    if (typeof body.publicEnabled !== "boolean") return NextResponse.json({ error: "publicEnabled ungültig" }, { status: 400 });
    const planError = body.publicEnabled ? featureError(tenant, "publicCalculator") : null;
    if (planError) return NextResponse.json({ error: planError }, { status: 403 });
    data.publicEnabled = body.publicEnabled;
  }
  if (body.publicPriceMode !== undefined) {
    if (!isPriceMode(body.publicPriceMode)) return NextResponse.json({ error: "Preisanzeige ungültig" }, { status: 400 });
    data.publicPriceMode = body.publicPriceMode;
  }
  if (body.embedOrigins !== undefined) {
    const parsed = parseOrigins(body.embedOrigins);
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    data.embedOrigins = parsed.origins;
  }
  if (body.offerValidityDays !== undefined) {
    const d = body.offerValidityDays;
    if (typeof d !== "number" || !Number.isInteger(d) || d < MIN_VALIDITY_DAYS || d > MAX_VALIDITY_DAYS) {
      return NextResponse.json({ error: `Gültigkeit muss zwischen ${MIN_VALIDITY_DAYS} und ${MAX_VALIDITY_DAYS} Tagen liegen` }, { status: 400 });
    }
    data.offerValidityDays = d;
  }
  if (body.webhookUrl !== undefined) {
    const checked = validateWebhookUrl(body.webhookUrl);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    const planError = checked.url ? featureError(tenant, "webhook") : null;
    if (planError) return NextResponse.json({ error: planError }, { status: 403 });
    data.webhookUrl = checked.url;
    // Geheimnis beim ersten Einrichten erzeugen; bleibt beim Ändern der URL erhalten.
    if (checked.url && !tenant.webhookSecret) data.webhookSecret = newWebhookSecret();
  }

  const updated = await prisma.tenant.update({ where: { id: tenant.id }, data });
  return NextResponse.json(settingsDto(updated));
}
