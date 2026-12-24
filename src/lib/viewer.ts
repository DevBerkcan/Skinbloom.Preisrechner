/** Rolle und Höchstrabatt des angemeldeten Zugangs für die Oberfläche (Durchsetzung: Server). */
import type { AuthContext } from "@/lib/authz";
import { maxDiscountOf } from "@/lib/discountLimit";
import type { Viewer } from "@/components/homepage";

export const viewerOf = (auth: AuthContext, tenant: { maxDiscountStaff: number | null; maxDiscountOwner: number | null }): Viewer => ({
  role: auth.role,
  maxDiscount: maxDiscountOf(auth, tenant),
});
