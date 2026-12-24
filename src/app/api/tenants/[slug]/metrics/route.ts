import { NextRequest, NextResponse } from "next/server";
import { requireTenantOwner } from "@/lib/authz";
import { metricsFor, parsePeriod } from "@/lib/metrics";

export const dynamic = "force-dynamic";

/** Kennzahlen des eigenen Mandanten (Inhaber und Superadmin). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const guard = await requireTenantOwner((await params).slug);
  if (!guard.ok) return guard.response;
  const days = parsePeriod(request.nextUrl.searchParams.get("days"));
  const [metrics] = await metricsFor([guard.value.tenant.id], days);
  return NextResponse.json(metrics);
}
