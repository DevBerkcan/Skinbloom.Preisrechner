import type { Prisma } from "@prisma/client";
import type { GenderPricingData, Pricing } from "@/app/types/types";
import { validPrice } from "./pricing";
import { quantityLimits } from "./quantity";
import { canRecur, isInterval, isPriceType } from "./quote";
import type { Treatment } from "@/app/types/types";

interface ServiceWithType {
  id: string;
  gender: string;
  serviceTypeId: string;
  serviceType: { id: string; name: string };
  name: string;
  priceArea5: number | null;
  priceArea3: number | null;
  priceSingle: number;
  sortOrder: number;
  isActive: boolean;
  isPackage?: boolean;
  sessions?: number;
  packageItems?: { service: { id: string; name: string } }[];
  priceType?: string;
  unit?: string | null;
  quantityMin?: number | null;
  quantityMax?: number | null;
  quantityStep?: number | null;
  surchargePercent?: number | null;
  minPrice?: number | null;
  recurringInterval?: string | null;
  priceFrom?: boolean;
  isExample?: boolean;
}

/** Prisma-include für alles, was der Rechner über Pakete wissen muss. */
export const pricingInclude = {
  serviceType: true,
  packageItems: { include: { service: { select: { id: true, name: true } } } },
} satisfies Prisma.TenantServiceInclude;

export function transformToGenderPricingData(services: ServiceWithType[]): GenderPricingData {
  const result: GenderPricingData = {};

  for (const service of services) {
    const gender = service.gender;
    const typeName = service.serviceType.name;

    if (!result[gender]) result[gender] = {};
    if (!result[gender][typeName]) result[gender][typeName] = [];

    result[gender][typeName].push({
      id: service.id,
      name: service.name,
      pricing: tierPricing(service),
      ...(service.isPackage
        ? {
            package: {
              itemIds: (service.packageItems ?? []).map((i) => i.service.id),
              itemNames: (service.packageItems ?? []).map((i) => i.service.name),
              sessions: service.sessions ?? 1,
            },
          }
        : {}),
      ...phase4Fields(service),
    });
  }

  return result;
}

/** Preisart & Co. – nur Felder, die vom Standard (Staffel) abweichen. */
function phase4Fields(s: ServiceWithType): Partial<Treatment> {
  const out: Partial<Treatment> = {};
  const type = !s.isPackage && isPriceType(s.priceType) && s.priceType !== "tiered" ? s.priceType : null;
  if (type) out.priceType = type;
  if (type === "quantity") {
    out.quantity = quantityLimits(s);
    if (s.unit) out.unit = s.unit;
  }
  if (type === "surcharge" && validPrice(s.surchargePercent) !== undefined) out.surchargePercent = s.surchargePercent!;
  if (validPrice(s.minPrice) !== undefined) out.minPrice = s.minPrice!;
  if (type && canRecur(type) && isInterval(s.recurringInterval)) out.interval = s.recurringInterval;
  if (s.priceFrom) out.priceFrom = true;
  if (s.isExample) out.isExample = true;
  return out;
}
/** 0 oder leer = kein Staffelpreis (nicht "0 €") – solche Schlüssel fehlen ganz. */
function tierPricing(service: ServiceWithType): Pricing {
  const pricing: Pricing = { "Einzelpreis pro Behandlung": service.priceSingle };
  const tier5 = validPrice(service.priceArea5);
  const tier3 = validPrice(service.priceArea3);
  if (tier5 !== undefined) pricing["ab 5 Areale"] = tier5;
  if (tier3 !== undefined) pricing["ab 3 Areale"] = tier3;
  return pricing;
}

