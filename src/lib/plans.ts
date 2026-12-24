/** Tarife laden (Standard + PLANS_JSON) und Limits prüfen. */
import prisma from "@/lib/prisma";
import { DEFAULT_PLANS, type Plan, type PlanLimits } from "@/config/plans";

const isLimit = (v: unknown) => v === null || (typeof v === "number" && Number.isInteger(v) && v >= 0);

/** Prüft einen Tarif aus der Konfiguration; fehlende Limits = wie Standard (unbegrenzt / enthalten). */
export function parsePlan(raw: unknown): Plan | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const l = (r.limits ?? {}) as Record<string, unknown>;
  const base = DEFAULT_PLANS.standard.limits;
  const limits: PlanLimits = {
    services: l.services === undefined ? base.services : (l.services as number | null),
    team: l.team === undefined ? base.team : (l.team as number | null),
    publicCalculator: l.publicCalculator === undefined ? base.publicCalculator : (l.publicCalculator as boolean),
    webhook: l.webhook === undefined ? base.webhook : (l.webhook as boolean),
  };
  if (!isLimit(limits.services) || !isLimit(limits.team)) return null;
  if (typeof limits.publicCalculator !== "boolean" || typeof limits.webhook !== "boolean") return null;
  const price = r.monthlyPriceCents ?? null;
  if (price !== null && !(typeof price === "number" && Number.isInteger(price) && price >= 0)) return null;
  if (typeof r.label !== "string" || !r.label.trim()) return null;
  return { label: r.label.trim(), monthlyPriceCents: price as number | null, limits };
}

/** Alle Tarife. Ungültige Einträge in PLANS_JSON werden ignoriert (und geloggt). */
export function loadPlans(json = process.env.PLANS_JSON): Record<string, Plan> {
  const plans: Record<string, Plan> = { ...DEFAULT_PLANS };
  if (!json) return plans;
  try {
    const parsed = JSON.parse(json) as Record<string, unknown>;
    for (const [key, raw] of Object.entries(parsed)) {
      const plan = /^[a-z0-9-]{1,32}$/.test(key) ? parsePlan(raw) : null;
      if (plan) plans[key] = plan;
      else console.error(`PLANS_JSON: Tarif "${key}" ist ungültig und wird ignoriert`);
    }
  } catch {
    console.error("PLANS_JSON ist kein gültiges JSON – es gelten die Standard-Tarife");
  }
  return plans;
}

export const planOf = (key: string | null | undefined): Plan => loadPlans()[key ?? ""] ?? DEFAULT_PLANS.standard;
export const isPlanKey = (key: unknown): key is string => typeof key === "string" && key in loadPlans();

type Countable = "services" | "team";

const LIMIT_TEXT: Record<Countable, (n: number) => string> = {
  services: (n) => `Ihr Tarif erlaubt höchstens ${n} Leistungen.`,
  team: (n) => `Ihr Tarif erlaubt höchstens ${n} Zugänge.`,
};

/**
 * Prüft, ob `adding` weitere Einträge erlaubt sind. Demo-Mandanten haben keine Limits.
 * Liefert Fehlertext oder null.
 */
export async function limitError(tenantId: string, what: Countable, adding = 1): Promise<string | null> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { plan: true, isDemo: true } });
  if (!tenant || tenant.isDemo) return null;
  const max = planOf(tenant.plan).limits[what];
  if (max === null) return null;
  const count =
    what === "services"
      ? await prisma.tenantService.count({ where: { tenantId } })
      : await prisma.admin.count({ where: { tenantId } });
  return count + adding > max ? LIMIT_TEXT[what](max) : null;
}

export const FEATURE_TEXT = {
  publicCalculator: "Der öffentliche Rechner ist in Ihrem Tarif nicht enthalten.",
  webhook: "Webhooks sind in Ihrem Tarif nicht enthalten.",
} as const;

export function featureError(tenant: { plan: string; isDemo: boolean }, feature: keyof typeof FEATURE_TEXT): string | null {
  if (tenant.isDemo) return null;
  return planOf(tenant.plan).limits[feature] ? null : FEATURE_TEXT[feature];
}
