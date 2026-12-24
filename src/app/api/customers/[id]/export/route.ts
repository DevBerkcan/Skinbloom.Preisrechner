import { NextRequest, NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { audit } from "@/lib/privacy";
import { loadOwnCustomer } from "@/lib/customerAccess";

type Params = { params: Promise<{ id: string }> };

/** Auskunft (Art. 15 DSGVO): alle gespeicherten Daten des Kunden als JSON-Datei. */
export async function GET(_request: NextRequest, { params }: Params) {
  const result = await loadOwnCustomer(params);
  if (!result.ok) return result.response;
  const { customer, auth } = result;

  await audit({ action: "customer.export", tenantId: customer.tenantId, adminId: auth.adminId, customerId: customer.id });
  const [tenant, accessLog, offers] = await Promise.all([
    customer.tenantId
      ? prisma.tenant.findUnique({ where: { id: customer.tenantId }, select: { name: true, contactEmail: true, website: true } })
      : null,
    prisma.auditLog.findMany({
      where: { customerId: customer.id },
      select: { createdAt: true, action: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.offer.findMany({
      where: { customerId: customer.id },
      select: { createdAt: true, sentAt: true, lines: true, subtotalCents: true, discountBp: true, discountCents: true, totalCents: true, currency: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const { tenantId: _tenantId, healthConsentAdminId: _adminId, ...data } = customer;
  const payload = {
    exportedAt: new Date().toISOString(),
    controller: tenant,
    customer: data,
    offers,
    accessLog,
  };
  const filename = `kunde-${customer.lastName}-${customer.firstName}`.replace(/[^a-zA-Z0-9äöüÄÖÜß_-]+/g, "_");
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${encodeURIComponent(filename)}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
