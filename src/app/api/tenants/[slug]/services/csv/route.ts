import { NextResponse } from "next/server";
import { requireTenantOwner } from "@/lib/authz";
import { applyImport, exportCsv, planImport } from "@/lib/serviceBulk";
import { limitError } from "@/lib/plans";

type Params = { params: Promise<{ slug: string }> };

/** Obergrenze für hochgeladene CSV-Dateien (Zeichen). */
const MAX_CSV_LENGTH = 1_000_000;

/** CSV-Export der Preisliste (Semikolon, Dezimalkomma, UTF-8 mit BOM – öffnet direkt in Excel). */
export async function GET(_request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantOwner(slug);
  if (!guard.ok) return guard.response;

  const csv = await exportCsv(guard.value.tenant.id);
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="preisliste-${guard.value.tenant.slug}-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

/**
 * CSV-Import. Ohne `apply` nur Vorschau. Mit `apply: true` wird gespeichert –
 * aber nur, wenn die Datei fehlerfrei ist. Gelöscht wird nie.
 */
export async function POST(request: Request, { params }: Params) {
  const { slug } = await params;
  const guard = await requireTenantOwner(slug);
  if (!guard.ok) return guard.response;

  const body = await request.json().catch(() => null);
  if (typeof body?.csv !== "string") return NextResponse.json({ error: "CSV fehlt" }, { status: 400 });
  if (body.csv.length > MAX_CSV_LENGTH) return NextResponse.json({ error: "Datei ist zu groß" }, { status: 413 });

  const plan = await planImport(guard.value.tenant.id, body.csv);
  if (body.apply !== true) return NextResponse.json({ applied: false, ...plan });
  if (plan.errors.length > 0) {
    return NextResponse.json({ applied: false, ...plan, error: "Die Datei enthält Fehler – nichts gespeichert" }, { status: 400 });
  }
  const planError = plan.creates.length ? await limitError(guard.value.tenant.id, "services", plan.creates.length) : null;
  if (planError) return NextResponse.json({ applied: false, ...plan, error: planError }, { status: 403 });
  await applyImport(guard.value.tenant.id, plan);
  return NextResponse.json({ applied: true, ...plan });
}
