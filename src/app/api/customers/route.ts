import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireAuth, requireTenantAccess } from "@/lib/authz";
import {
  HEALTH_CONSENT_VERSION,
  audit,
  customerListSelect,
  normalizeHealthInfo,
  purgeExpiredCustomers,
} from "@/lib/privacy";
import { isValidDiscount } from "@/lib/pricing";
import { customerSummary, offerData, validityDaysOf, quoteSelection, rejectsClientPrices, toOfferDto } from "@/lib/offers";
import type { Quote } from "@/lib/quote";
import { defaultDimensionValue } from "@/lib/calculatorData";
import { checkDiscount } from "@/lib/discountLimit";

/**
 * Ermittelt, welcher Mandant gemeint ist:
 * - mit `slug` → dieser Mandant (nur wenn der Admin Zugriff hat)
 * - ohne `slug` → Mandanten-Admin: der eigene; Superadmin: keiner (= alle)
 */
async function resolveTenantScope(slug: string | null) {
  if (slug) {
    const guard = await requireTenantAccess(slug);
    if (!guard.ok) return guard;
    return { ok: true as const, auth: guard.value.auth, tenantId: guard.value.tenant.id as string | null };
  }
  const guard = await requireAuth();
  if (!guard.ok) return guard;
  return { ok: true as const, auth: guard.value, tenantId: guard.value.tenantId };
}

// GET - Kunden abrufen (?slug=<mandant>), ohne Gesundheitsangaben
export async function GET(request: NextRequest) {
  const scope = await resolveTenantScope(request.nextUrl.searchParams.get("slug"));
  if (!scope.ok) return scope.response;

  try {
    // Abgelaufene Kunden zuerst entfernen, damit sie nie mehr angezeigt werden
    await purgeExpiredCustomers(scope.tenantId ? { tenantId: scope.tenantId } : {});
    const customers = await prisma.customer.findMany({
      where: scope.tenantId ? { tenantId: scope.tenantId } : {},
      select: customerListSelect,
      orderBy: { createdAt: "desc" },
    });
    await audit({
      action: "customer.list",
      tenantId: scope.tenantId,
      adminId: scope.auth.adminId,
      details: { count: customers.length },
    });
    return NextResponse.json(customers);
  } catch (error) {
    console.error("Fehler beim Abrufen der Kunden:", error);
    return NextResponse.json({ error: "Fehler beim Abrufen der Kunden" }, { status: 500 });
  }
}

// POST - Neuen Kunden erstellen (tenantSlug im Body)
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { firstName, lastName, email, phone, gender, notes, tenantSlug } = body;

    const scope = await resolveTenantScope(typeof tenantSlug === "string" ? tenantSlug : null);
    if (!scope.ok) return scope.response;
    // Jeder Kunde gehört zu genau einem Mandanten (Superadmins müssen ihn angeben).
    if (!scope.tenantId) {
      return NextResponse.json({ error: "Mandant fehlt (tenantSlug)" }, { status: 400 });
    }

    if (!firstName || !lastName) {
      return NextResponse.json({ error: "Vorname und Nachname sind erforderlich" }, { status: 400 });
    }

    if (body.discountPercent != null && !isValidDiscount(body.discountPercent)) {
      return NextResponse.json({ error: "Rabatt muss zwischen 0 und 100 % liegen" }, { status: 400 });
    }
    const discountError = await checkDiscount(scope.auth, scope.tenantId, body.discountPercent);
    if (discountError) return NextResponse.json({ error: discountError }, { status: 403 });
    // Preise rechnet ausschließlich der Server – aus der Auswahl und den aktuellen Preisen.
    const clientPrices = rejectsClientPrices(body);
    if (clientPrices) return NextResponse.json({ error: clientPrices }, { status: 400 });
    let quote: Quote | null = null;
    if (Array.isArray(body.serviceIds) && body.serviceIds.length === 0) {
      quote = null;
    } else if (body.serviceIds !== undefined) {
      const q = await quoteSelection(scope.tenantId, body.serviceIds, body.discountPercent, { quantities: body.quantities });
      if (!q.ok) return NextResponse.json({ error: q.error }, { status: 400 });
      quote = q.value;
    }

    const healthInfo = normalizeHealthInfo(body.healthInfo);
    if (healthInfo) {
      const tenant = await prisma.tenant.findUnique({
        where: { id: scope.tenantId },
        select: { healthFieldEnabled: true },
      });
      if (!tenant?.healthFieldEnabled) {
        return NextResponse.json({ error: "Gesundheitsangaben sind für diesen Mandanten nicht aktiviert" }, { status: 400 });
      }
      if (body.healthConsent !== true) {
        return NextResponse.json({ error: "Für Gesundheitsangaben ist die ausdrückliche Einwilligung nötig" }, { status: 400 });
      }
    }

    const tenantId = scope.tenantId;
    const customerGender = typeof gender === "string" && gender !== "" ? gender : await defaultDimensionValue(tenantId);
    const { customer, offer } = await prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
      data: {
        firstName,
        lastName,
        email: email || null,
        phone: phone || null,
        gender: customerGender,
        notes: notes || null,
        ...(quote ? customerSummary(quote) : { discountPercent: body.discountPercent ?? null }),
        tenantId,
        ...(healthInfo
          ? {
              healthInfo,
              healthConsentAt: new Date(),
              healthConsentVersion: HEALTH_CONSENT_VERSION,
              healthConsentAdminId: scope.auth.adminId,
            }
          : {}),
      },
      });
      const offer = quote
        ? await tx.offer.create({
            data: offerData(quote, { tenantId, customerId: customer.id, gender: customer.gender, adminId: scope.auth.adminId, validityDays: await validityDaysOf(tx, tenantId) }),
          })
        : null;
      return { customer, offer };
    });
    await audit({
      action: "customer.create",
      tenantId: scope.tenantId,
      adminId: scope.auth.adminId,
      customerId: customer.id,
      details: { healthInfo: Boolean(healthInfo), offerId: offer?.id ?? null },
    });

    return NextResponse.json({ ...customer, offer: offer ? toOfferDto(offer) : null }, { status: 201 });
  } catch (error) {
    console.error("Fehler beim Erstellen des Kunden:", error);
    return NextResponse.json({ error: "Fehler beim Erstellen des Kunden" }, { status: 500 });
  }
}
