import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { loadOwnCustomer } from "@/lib/customerAccess";
import { isValidDiscount } from "@/lib/pricing";
import { customerSummary, offerData, validityDaysOf, quoteSelection, rejectsClientPrices, toOfferDto } from "@/lib/offers";
import type { Quote } from "@/lib/quote";
import { HEALTH_CONSENT_VERSION, audit, normalizeHealthInfo } from "@/lib/privacy";
import { checkDiscount } from "@/lib/discountLimit";

type Params = { params: Promise<{ id: string }> };

const badRequest = (error: string) => NextResponse.json({ error }, { status: 400 });

// GET - Einzelnen Kunden abrufen (inkl. Gesundheitsangaben)
export async function GET(request: NextRequest, { params }: Params) {
  try {
    const result = await loadOwnCustomer(params);
    if (!result.ok) return result.response;
    await audit({
      action: "customer.view",
      tenantId: result.customer.tenantId,
      adminId: result.auth.adminId,
      customerId: result.customer.id,
    });
    return NextResponse.json(result.customer);
  } catch (error) {
    console.error("Fehler beim Abrufen des Kunden:", error);
    return NextResponse.json({ error: "Fehler beim Abrufen des Kunden" }, { status: 500 });
  }
}

const TEXT_FIELDS = ["email", "phone", "notes"] as const;

// PUT - Kunden aktualisieren; nur mitgeschickte Felder werden geändert
export async function PUT(request: NextRequest, { params }: Params) {
  try {
    const result = await loadOwnCustomer(params);
    if (!result.ok) return result.response;
    const { customer, auth } = result;

    const body = await request.json();
    const data: Prisma.CustomerUpdateInput = {};
    if (body.firstName !== undefined) {
      if (!body.firstName) return badRequest("Vorname ist erforderlich");
      data.firstName = body.firstName;
    }
    if (body.lastName !== undefined) {
      if (!body.lastName) return badRequest("Nachname ist erforderlich");
      data.lastName = body.lastName;
    }
    for (const field of TEXT_FIELDS) {
      if (body[field] !== undefined) data[field] = body[field] || null;
    }
    if (body.gender !== undefined) data.gender = typeof body.gender === "string" ? body.gender : "";
    if (body.discountPercent !== undefined) {
      if (body.discountPercent !== null && !isValidDiscount(body.discountPercent)) {
        return badRequest("Rabatt muss zwischen 0 und 100 % liegen");
      }
      // Höchstrabatt der Rolle – ein bereits gespeicherter (z. B. vom Inhaber gewährter) Rabatt bleibt erlaubt.
      if (body.discountPercent !== customer.discountPercent && customer.tenantId) {
        const discountError = await checkDiscount(auth, customer.tenantId, body.discountPercent);
        if (discountError) return NextResponse.json({ error: discountError }, { status: 403 });
      }
      data.discountPercent = body.discountPercent;
    }
    // Neue Auswahl → Server rechnet neu und friert ein neues Angebot ein; alte bleiben unverändert.
    const clientPrices = rejectsClientPrices(body);
    if (clientPrices) return badRequest(clientPrices);
    let quote: Quote | null = null;
    if (body.serviceIds !== undefined) {
      if (!customer.tenantId) return badRequest("Kunde ist keinem Mandanten zugeordnet");
      const q = await quoteSelection(customer.tenantId, body.serviceIds, body.discountPercent ?? customer.discountPercent, { quantities: body.quantities });
      if (!q.ok) return badRequest(q.error);
      quote = q.value;
      Object.assign(data, customerSummary(quote));
    }

    let withdrawn = false;
    if (body.healthConsent === false) {
      // Widerruf: Angaben und Einwilligung löschen
      Object.assign(data, { healthInfo: null, healthConsentAt: null, healthConsentVersion: null, healthConsentAdminId: null });
      withdrawn = customer.healthInfo !== null || customer.healthConsentAt !== null;
    } else if (body.healthInfo !== undefined) {
      const healthInfo = normalizeHealthInfo(body.healthInfo);
      if (!healthInfo) {
        Object.assign(data, { healthInfo: null, healthConsentAt: null, healthConsentVersion: null, healthConsentAdminId: null });
      } else {
        const tenant = customer.tenantId
          ? await prisma.tenant.findUnique({ where: { id: customer.tenantId }, select: { healthFieldEnabled: true } })
          : null;
        if (!tenant?.healthFieldEnabled) return badRequest("Gesundheitsangaben sind für diesen Mandanten nicht aktiviert");
        const freshConsent = body.healthConsent === true;
        if (!freshConsent && !customer.healthConsentAt) {
          return badRequest("Für Gesundheitsangaben ist die ausdrückliche Einwilligung nötig");
        }
        data.healthInfo = healthInfo;
        if (freshConsent) {
          Object.assign(data, {
            healthConsentAt: new Date(),
            healthConsentVersion: HEALTH_CONSENT_VERSION,
            healthConsentAdminId: auth.adminId,
          });
        }
      }
    }

    const { updated, offer } = await prisma.$transaction(async (tx) => {
      const updated = await tx.customer.update({ where: { id: customer.id }, data });
      const offer =
        quote && quote.lines.length > 0
          ? await tx.offer.create({
              data: offerData(quote, { tenantId: customer.tenantId!, customerId: customer.id, gender: updated.gender, adminId: auth.adminId, validityDays: await validityDaysOf(tx, customer.tenantId!) }),
            })
          : null;
      return { updated, offer };
    });
    await audit({
      action: withdrawn ? "customer.health-consent-withdrawn" : "customer.update",
      tenantId: customer.tenantId,
      adminId: auth.adminId,
      customerId: customer.id,
      details: { fields: Object.keys(data), offerId: offer?.id ?? null },
    });

    return NextResponse.json({ ...updated, offer: offer ? toOfferDto(offer) : null });
  } catch (error) {
    console.error("Fehler beim Aktualisieren des Kunden:", error);
    return NextResponse.json({ error: "Fehler beim Aktualisieren des Kunden" }, { status: 500 });
  }
}

// DELETE - Kunden löschen (endgültig)
export async function DELETE(request: NextRequest, { params }: Params) {
  try {
    const result = await loadOwnCustomer(params);
    if (!result.ok) return result.response;

    await prisma.customer.delete({ where: { id: result.customer.id } });
    await audit({
      action: "customer.delete",
      tenantId: result.customer.tenantId,
      adminId: result.auth.adminId,
      customerId: result.customer.id,
    });

    return NextResponse.json({ message: "Kunde gelöscht" });
  } catch (error) {
    console.error("Fehler beim Löschen des Kunden:", error);
    return NextResponse.json({ error: "Fehler beim Löschen des Kunden" }, { status: 500 });
  }
}
