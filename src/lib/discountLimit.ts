/** Höchstrabatt je Rolle (Tenant.maxDiscountStaff / maxDiscountOwner). Superadmins: ohne Grenze. */
import prisma from "@/lib/prisma";
import type { AuthContext } from "@/lib/authz";
import { formatPercent } from "@/lib/discountText";

export function maxDiscountOf(
  auth: Pick<AuthContext, "isSuperAdmin" | "role">,
  tenant: { maxDiscountStaff: number | null; maxDiscountOwner: number | null }
): number {
  if (auth.isSuperAdmin) return 100;
  const limit = auth.role === "staff" ? tenant.maxDiscountStaff : tenant.maxDiscountOwner;
  return limit ?? 100;
}

export async function maxDiscountFor(auth: AuthContext, tenantId: string): Promise<number> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { maxDiscountStaff: true, maxDiscountOwner: true } });
  return tenant ? maxDiscountOf(auth, tenant) : 0;
}

/** Fehlertext, wenn der Rabatt über dem erlaubten Höchstwert liegt. */
export function discountLimitText(discount: unknown, max: number): string | null {
  if (typeof discount !== "number" || discount <= max) return null;
  return `Ihr Höchstrabatt beträgt ${formatPercent(max)} %`;
}

/** Prüft einen neu gesetzten Rabatt gegen die Rolle des angemeldeten Admins. */
export async function checkDiscount(auth: AuthContext, tenantId: string, discount: unknown): Promise<string | null> {
  if (typeof discount !== "number" || discount === 0) return null;
  return discountLimitText(discount, await maxDiscountFor(auth, tenantId));
}

export const isValidDiscountLimit = (v: unknown): v is number | null =>
  v === null || (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100 && Math.round(v * 100) === v * 100);
