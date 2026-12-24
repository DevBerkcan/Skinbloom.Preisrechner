import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { purgeExpiredCustomers, purgeExpiredLeads, purgeWebhookDeliveries } from "@/lib/privacy";
import { purgeRateLimits } from "@/lib/rateLimit";
import { purgeExpiredTenants } from "@/lib/tenantLifecycle";
import prisma from "@/lib/prisma";

export const dynamic = "force-dynamic";

function authorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Löschfristen aller Mandanten anwenden. Aufruf durch einen Zeitplan (z. B. täglich)
 * mit "Authorization: Bearer $CRON_SECRET". Ohne gesetztes CRON_SECRET immer gesperrt.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Nicht berechtigt" }, { status: 401 });
  const deleted = await purgeExpiredCustomers();
  const leadsDeleted = await purgeExpiredLeads();
  const rateLimits = await purgeRateLimits();
  const webhookLog = await purgeWebhookDeliveries();
  const tenantsPurged = await purgeExpiredTenants();
  // Abgelaufene oder benutzte Einmal-Links nach einem Tag entfernen
  const { count: authTokens } = await prisma.authToken.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date(Date.now() - 86_400_000) } }, { usedAt: { lt: new Date(Date.now() - 86_400_000) } }] },
  });
  return NextResponse.json({ deleted, leadsDeleted, rateLimits, webhookLog, tenantsPurged, authTokens });
}
