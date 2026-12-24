import type { OfferDto } from "@/lib/offers";
import { fromCents } from "@/lib/quote";
import { INTERVAL_ADJECTIVE, lineDetail } from "@/lib/lineText";

/** PDF-/E-Mail-Werte ausschließlich aus dem gespeicherten Server-Angebot. */
export function offerAmounts(
  offer: Pick<OfferDto, "lines" | "subtotalCents" | "discountBp" | "discountCents" | "totalCents" | "validUntil" | "createdAt"> &
    Partial<Pick<OfferDto, "recurring" | "priceFrom">>
) {
  return {
    selectedAreas: offer.lines.map((l) => ({
      name: l.name,
      price: fromCents(l.unitCents),
      detail: lineDetail(l) || undefined,
      interval: l.interval,
      priceFrom: l.priceFrom === true,
    })),
    subtotal: fromCents(offer.subtotalCents),
    discountPercent: offer.discountBp / 100,
    discountAmount: fromCents(offer.discountCents),
    total: fromCents(offer.totalCents),
    recurring: (offer.recurring ?? []).map((r) => ({
      label: INTERVAL_ADJECTIVE[r.interval],
      subtotal: fromCents(r.subtotalCents),
      discount: fromCents(r.discountCents),
      total: fromCents(r.totalCents),
    })),
    priceFrom: offer.priceFrom ?? false,
    validUntil: offer.validUntil,
    offerDate: offer.createdAt,
  };
}

export type OfferAmounts = ReturnType<typeof offerAmounts>;
