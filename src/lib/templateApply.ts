/**
 * Wendet eine Branchenvorlage auf einen (neuen) Mandanten an: Begriffe, Dimension, Staffelgrenzen
 * und – auf Wunsch – Beispiel-Leistungen samt Paketen und Bedingungen. Beispielpreise werden
 * als solche markiert (isExample).
 */
import type { Prisma } from "@prisma/client";
import { NO_DIMENSION } from "@/lib/terms";
import { scalePrice, type IndustryTemplate } from "@/lib/templates";

type Db = Prisma.TransactionClient;

/** Mandanten-Felder einer Vorlage (für tenant.create/update). */
export function templateTenantFields(t: IndustryTemplate) {
  return {
    industry: t.id,
    terms: { ...t.terms } as Prisma.InputJsonValue,
    dimensionLabel: t.dimension?.label ?? null,
    dimensionOptions: t.dimension?.options.map((o) => o.value) ?? [],
    tier3At: t.tiers.tier3At,
    tier5At: t.tiers.tier5At,
  };
}

/** Legt die Beispiel-Leistungen einer Vorlage an. Liefert die Anzahl angelegter Leistungen. */
export async function createTemplateServices(db: Db, tenantId: string, t: IndustryTemplate): Promise<number> {
  const options = t.dimension?.options ?? [{ value: NO_DIMENSION, factor: 1 }];
  let created = 0;
  const conditions: Prisma.ServiceConditionCreateManyInput[] = [];
  const packages: Prisma.PackageItemCreateManyInput[] = [];

  const typeIds: string[] = [];
  for (const [ci, cat] of t.categories.entries()) {
    typeIds.push((await db.tenantServiceType.create({ data: { tenantId, name: cat.name, sortOrder: ci } })).id);
  }
  for (const opt of options) {
    // Pakete und Bedingungen beziehen sich auf Namen innerhalb desselben Dimensionswerts
    const idByName = new Map<string, string>();
    for (const [ci, cat] of t.categories.entries()) {
      for (const [si, s] of cat.services.entries()) {
        const row = await db.tenantService.create({
          data: {
            tenantId,
            serviceTypeId: typeIds[ci],
            gender: opt.value,
            name: s.name,
            priceSingle: scalePrice(s.price, opt.factor),
            priceArea3: s.tier3 !== undefined ? scalePrice(s.tier3, opt.factor) : null,
            priceArea5: s.tier5 !== undefined ? scalePrice(s.tier5, opt.factor) : null,
            sortOrder: si + 1,
            isPackage: Boolean(s.packageOf),
            priceType: s.packageOf ? "tiered" : s.type ?? "tiered",
            unit: s.unit ?? null,
            quantityMin: s.qMin ?? null,
            quantityMax: s.qMax ?? null,
            quantityStep: s.qStep ?? null,
            surchargePercent: s.surchargePercent ?? null,
            minPrice: s.minPrice !== undefined ? scalePrice(s.minPrice, opt.factor) : null,
            recurringInterval: s.interval ?? null,
            priceFrom: Boolean(s.from),
            isExample: true,
          },
        });
        idByName.set(s.name, row.id);
        created++;
      }
    }
    for (const s of t.categories.flatMap((c) => c.services)) {
      const id = idByName.get(s.name)!;
      for (const n of s.packageOf ?? []) if (idByName.has(n)) packages.push({ packageId: id, serviceId: idByName.get(n)! });
      for (const [kind, names] of [["requires", s.requires], ["excludes", s.excludes], ["showIf", s.showIf]] as const) {
        for (const n of names ?? []) {
          if (idByName.has(n)) conditions.push({ tenantId, kind, serviceId: id, targetId: idByName.get(n)! });
        }
      }
    }
  }
  if (packages.length) await db.packageItem.createMany({ data: packages });
  if (conditions.length) await db.serviceCondition.createMany({ data: conditions });
  return created;
}
