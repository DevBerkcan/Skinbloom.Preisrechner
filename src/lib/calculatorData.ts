/** Daten für Rechner-Seiten (Beratung und öffentlich), die über die Preisliste hinausgehen. */
import prisma from "@/lib/prisma";
import type { Condition, ConditionKind } from "@/lib/conditions";
import { dimensionOf, dimensionValues } from "@/lib/terms";

/** Bedingungen zwischen aktiven Leistungen eines Mandanten. */
export async function activeConditions(tenantId: string): Promise<Condition[]> {
  const rows = await prisma.serviceCondition.findMany({
    where: { tenantId, service: { isActive: true }, target: { isActive: true } },
    select: { kind: true, serviceId: true, targetId: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({ kind: r.kind as ConditionKind, serviceId: r.serviceId, targetId: r.targetId }));
}

/** Erster Wert der Mandanten-Dimension (z. B. "Frau"), "" ohne Dimension. */
export async function defaultDimensionValue(tenantId: string): Promise<string> {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { dimensionLabel: true, dimensionOptions: true } });
  return t ? dimensionValues(dimensionOf(t))[0] : "";
}
