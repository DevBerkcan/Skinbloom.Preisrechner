import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/lib/authz";
import { loadPlans } from "@/lib/plans";

export const dynamic = "force-dynamic";

/** Konfigurierte Tarife (Standard + PLANS_JSON) */
export async function GET() {
  const guard = await requireSuperAdmin();
  if (!guard.ok) return guard.response;
  return NextResponse.json(Object.entries(loadPlans()).map(([key, plan]) => ({ key, ...plan })));
}
