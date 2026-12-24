import type { Lead, Offer } from "@prisma/client";
import { toOfferDto, type OfferDto } from "@/lib/offers";

export interface LeadDto {
  id: string;
  status: string;
  kind: string;
  name: string;
  email: string;
  phone: string | null;
  message: string | null;
  preferredDate: string | null;
  preferredTime: string | null;
  gender: string | null;
  source: string;
  internalNote: string | null;
  consentAt: string;
  statusChangedAt: string;
  createdAt: string;
  offers: OfferDto[];
}

export function toLeadDto(lead: Lead & { offers?: Offer[] }): LeadDto {
  return {
    id: lead.id,
    status: lead.status,
    kind: lead.kind,
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
    message: lead.message,
    preferredDate: lead.preferredDate ? lead.preferredDate.toISOString().slice(0, 10) : null,
    preferredTime: lead.preferredTime,
    gender: lead.gender,
    source: lead.source,
    internalNote: lead.internalNote,
    consentAt: lead.consentAt.toISOString(),
    statusChangedAt: lead.statusChangedAt.toISOString(),
    createdAt: lead.createdAt.toISOString(),
    offers: (lead.offers ?? []).map(toOfferDto),
  };
}
