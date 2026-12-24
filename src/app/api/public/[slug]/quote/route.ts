import { NextRequest, NextResponse } from "next/server";
import { quoteSelection } from "@/lib/offers";
import { findPublicTenant, priceModeOf, publicQuoteView } from "@/lib/publicCalc";
import { clientIp, hit } from "@/lib/rateLimit";
import { PUBLIC_LIMITS, noStore, notFoundJson, readJson, tooMany } from "@/lib/publicHttp";

export const dynamic = "force-dynamic";

/**
 * Öffentliche Preisberechnung: nur Leistungs-IDs und Geschlecht rein, nur die Sicht
 * des Preis-Modus raus. Kein Rabatt, keine internen Daten.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const limit = await hit("quote", `${clientIp(request.headers)}`, PUBLIC_LIMITS.quotePerIp, 60);
  if (!limit.ok) return tooMany(limit);

  const tenant = await findPublicTenant(slug);
  if (!tenant) return notFoundJson();

  const body = await readJson(request, 20_000);
  if (body === "too-large") return NextResponse.json({ error: "Anfrage zu groß" }, { status: 413 });
  if (!body || typeof body.gender !== "string") return NextResponse.json({ error: "Auswahl ungültig" }, { status: 400 });

  const q = await quoteSelection(tenant.id, body.serviceIds, 0, { gender: body.gender, quantities: body.quantities });
  if (!q.ok) return NextResponse.json({ error: q.error }, { status: 400 });
  return NextResponse.json(publicQuoteView(q.value, priceModeOf(tenant)), { headers: noStore });
}
