"use client";

import { useState } from "react";
import { Mail, Loader2, Check } from "lucide-react";
import { useTenant } from "./TenantContext";
import { generateQuotePDF, type PDFData, type PDFLine } from "@/lib/pdfGenerator";

interface EmailButtonProps {
  /** Gespeichertes Angebot – der Server versendet nur dieses, an die Adresse des Kunden */
  offerId: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  gender: string;
  selectedAreas: PDFLine[];
  recurring?: PDFData["recurring"];
  priceFrom?: boolean;
  subtotal: number;
  discountPercent: number;
  discountAmount?: number;
  total: number;
  /** Gültig bis / Datum des gespeicherten Angebots (ISO) */
  validUntil?: string | null;
  offerDate?: string;
  disabled?: boolean;
}

export function EmailButton({
  offerId,
  customerName,
  customerEmail,
  customerPhone,
  gender,
  selectedAreas,
  recurring,
  priceFrom,
  subtotal,
  discountPercent,
  discountAmount,
  total,
  validUntil,
  offerDate,
  disabled = false,
}: EmailButtonProps) {
  const tenant = useTenant();
  const [isSending, setIsSending] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSendEmail = async () => {
    if (disabled || isSending || !customerEmail) return;

    setIsSending(true);
    try {
      // Generate PDF first
      const pdfBlob = await generateQuotePDF({
        customerName,
        customerEmail,
        customerPhone,
        gender,
        selectedAreas,
        recurring,
        priceFrom,
        subtotal,
        discountPercent,
        discountAmount,
        total,
        date: offerDate ? new Date(offerDate) : new Date(),
        validUntil: validUntil ? new Date(validUntil) : null,
        tenant,
      });

      // Send via API
      const formData = new FormData();
      formData.append("offerId", offerId);
      formData.append("pdf", pdfBlob, "angebot.pdf");
      if (tenant?.slug) formData.append("tenantSlug", tenant.slug);

      const response = await fetch("/api/offers/send-email", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "E-Mail konnte nicht gesendet werden");
      }

      setSent(true);
      setTimeout(() => setSent(false), 3000);
    } catch (error) {
      console.error("Error sending email:", error);
      alert(error instanceof Error ? error.message : "Fehler beim Senden der E-Mail.");
    } finally {
      setIsSending(false);
    }
  };

  if (!customerEmail) {
    return null;
  }

  return (
    <button
      onClick={handleSendEmail}
      disabled={disabled || isSending || sent}
      className={`flex items-center gap-2 px-4 py-2 rounded-md transition-all ${
        sent
          ? "bg-green-500 text-white"
          : "bg-main-color text-white hover:opacity-90 disabled:opacity-50"
      }`}
    >
      {isSending ? (
        <Loader2 size={18} className="animate-spin" />
      ) : sent ? (
        <Check size={18} />
      ) : (
        <Mail size={18} />
      )}
      {sent ? "Gesendet!" : "Per E-Mail senden"}
    </button>
  );
}
