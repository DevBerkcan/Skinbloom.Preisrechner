"use client";

import { formatEuro } from "@/lib/format";
import { useState } from "react";
import { useParams } from "next/navigation";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { UserPlus, CheckCircle, FilePlus, X, AlertCircle } from "lucide-react";
import { PDFButton } from "./PDFButton";
import { EmailButton } from "./EmailButton";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useTenant, useVocabulary } from "./TenantContext";
import { HEALTH_CONSENT_TEXT, MAX_HEALTH_LENGTH } from "@/lib/privacyText";
import { fromCents, toCents } from "@/lib/quote";
import { offerAmounts } from "@/lib/offerAmounts";
import type { OfferDto } from "@/lib/offers";

interface CustomerData {
  id?: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  gender: string;
  notes: string;
  healthInfo: string;
  healthConsent: boolean;
}

interface CustomerDialogProps {
  onSave: (customer: CustomerData) => void;
  currentGender?: string;
  selectedAreas?: { name: string; price: number }[];
  totalPrice?: number;
  /** Summe vor Rabatt und Rabatt in %, damit PDF/E-Mail den Rabatt korrekt ausweisen */
  subtotal?: number;
  discountPercent?: number;
  /** Gewählte Leistungen – der Server rechnet daraus das Angebot selbst */
  serviceIds?: string[];
  /** Mengen bei Menge × Einheit */
  quantities?: Record<string, number>;
  triggerClassName?: string;
  triggerLabel?: string;
}

/** Beträge für PDF/E-Mail ausschließlich aus dem vom Server gespeicherten Angebot. */
const CustomerDialog = ({
  onSave,
  currentGender,
  selectedAreas = [],
  totalPrice = 0,
  subtotal,
  discountPercent = 0,
  serviceIds = [],
  quantities,
  triggerClassName,
  triggerLabel,
}: CustomerDialogProps) => {
  const vocab = useVocabulary();
  const defaultGender = currentGender ?? vocab.dimension?.options[0] ?? "";
  // Der Dialog lebt auf /[slug] – darüber wird der Kunde dem Mandanten zugeordnet.
  const params = useParams<{ slug?: string }>();
  const tenantSlug = params?.slug;
  const tenant = useTenant();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [savedCustomer, setSavedCustomer] = useState<CustomerData | null>(null);
  const [savedOffer, setSavedOffer] = useState<OfferDto | null>(null);
  const [errorDialog, setErrorDialog] = useState<{ open: boolean; message: string }>({
    open: false,
    message: "",
  });
  const [formData, setFormData] = useState<CustomerData>({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    gender: defaultGender,
    notes: "",
    healthInfo: "",
    healthConsent: false,
  });

  const showError = (message: string) => {
    setErrorDialog({ open: true, message });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.firstName || !formData.lastName) {
      showError("Bitte Vorname und Nachname eingeben.");
      return;
    }
    if (formData.healthInfo.trim() && !formData.healthConsent) {
      showError("Gesundheitsangaben dürfen nur mit ausdrücklicher Einwilligung gespeichert werden.");
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...formData,
          healthInfo: tenant?.healthFieldEnabled ? formData.healthInfo : undefined,
          healthConsent: tenant?.healthFieldEnabled ? formData.healthConsent : undefined,
          serviceIds,
          quantities,
          discountPercent,
          tenantSlug,
        }),
      });

      if (response.ok) {
        const customer = await response.json();
        onSave(customer);
        setSavedOffer(customer.offer ?? null);
        setSavedCustomer(formData);
      } else {
        const data = await response.json().catch(() => ({}));
        showError(data.error || "Fehler beim Speichern des Kunden. Bitte versuchen Sie es erneut.");
      }
    } catch (error) {
      console.error("Error:", error);
      showError("Ein unerwarteter Fehler ist aufgetreten.");
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setSavedCustomer(null);
    setSavedOffer(null);
    setFormData({
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      gender: defaultGender,
      notes: "",
      healthInfo: "",
      healthConsent: false,
    });
  };

  const defaultTriggerClass =
    "flex items-center gap-2 px-4 py-2.5 rounded-lg bg-main-color text-white text-sm font-medium min-h-[44px] hover:opacity-90 hover:shadow-md transition-all duration-200 active:scale-95";

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          // Beim Öffnen die aktuell im Rechner gewählte Variante übernehmen (nicht die vom ersten Rendern)
          if (next && !savedCustomer) setFormData((d) => ({ ...d, gender: defaultGender }));
          setOpen(next);
        }}
      >
        <DialogTrigger asChild>
          <button className={triggerClassName ?? defaultTriggerClass}>
            <UserPlus size={18} />
            {triggerLabel ?? "Neuer Kunde"}
          </button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-[425px]">
          {savedCustomer ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-main-color">
                  <CheckCircle size={24} />
                  Kunde gespeichert!
                </DialogTitle>
                <DialogDescription>
                  {savedCustomer.firstName} {savedCustomer.lastName} wurde erfolgreich angelegt.
                </DialogDescription>
              </DialogHeader>
              <div className="mt-4 space-y-4">
                <div
                  className="p-4 rounded-lg"
                  style={{ backgroundColor: "color-mix(in srgb, var(--tenant-main-color) 12%, transparent)" }}
                >
                  {savedOffer && savedOffer.totalCents !== toCents(totalPrice) && (
                    <p role="status" className="text-sm mb-3 text-amber-700 dark:text-amber-400">
                      Hinweis: Das Angebot wurde mit den aktuell hinterlegten Preisen berechnet und beträgt{" "}
                      {formatEuro(fromCents(savedOffer.totalCents))}.
                    </p>
                  )}
                  <p className="text-sm mb-3 text-main-color">
                    Jetzt können Sie ein Angebot als PDF erstellen oder per E-Mail versenden.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {savedOffer ? (
                      <>
                        <PDFButton
                          customerName={`${savedCustomer.firstName} ${savedCustomer.lastName}`}
                          customerEmail={savedCustomer.email}
                          customerPhone={savedCustomer.phone}
                          gender={savedCustomer.gender}
                          {...offerAmounts(savedOffer)}
                        />
                        {savedCustomer.email && (
                          <EmailButton
                            offerId={savedOffer.id}
                            customerName={`${savedCustomer.firstName} ${savedCustomer.lastName}`}
                            customerEmail={savedCustomer.email}
                            customerPhone={savedCustomer.phone}
                            gender={savedCustomer.gender}
                            {...offerAmounts(savedOffer)}
                          />
                        )}
                      </>
                    ) : (
                      <p className="text-sm text-gray-600 dark:text-gray-300">Ohne gewählte Leistungen gibt es kein Angebot.</p>
                    )}
                  </div>
                </div>
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={resetForm}
                    className="flex items-center gap-2 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                  >
                    <FilePlus size={16} />
                    Neuen Kunden anlegen
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      resetForm();
                    }}
                    className="flex items-center gap-2 px-4 py-2 bg-main-color text-white rounded-lg hover:opacity-90 transition-colors"
                  >
                    <CheckCircle size={16} />
                    Fertig
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Neuen Kunden anlegen</DialogTitle>
                <DialogDescription>
                  Erfasse die Kundendaten für das Beratungsgespräch.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-4 mt-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">
                      Vorname *
                    </label>
                    <input aria-label="Vorname"
                      type="text"
                      value={formData.firstName}
                      onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-main-color"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">
                      Nachname *
                    </label>
                    <input aria-label="Nachname"
                      type="text"
                      value={formData.lastName}
                      onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-main-color"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">
                    E-Mail
                  </label>
                  <input aria-label="E-Mail"
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-main-color"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">
                    Telefon
                  </label>
                  <input aria-label="Telefon"
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-main-color"
                  />
                </div>

                {vocab.dimension && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">
                      {vocab.dimension.label}
                    </label>
                    <select aria-label={vocab.dimension.label}
                      value={formData.gender}
                      onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-main-color"
                    >
                      {vocab.dimension.options.map((o) => (
                        <option key={o} value={o}>{o}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">
                    Notizen
                  </label>
                  <textarea aria-label="Notizen"
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-main-color"
                    placeholder="z. B. Terminwunsch, Rückfragen – keine Gesundheitsangaben"
                  />
                </div>

                {tenant?.healthFieldEnabled && (
                  <fieldset className="border border-gray-200 dark:border-gray-700 rounded-lg p-3 space-y-2" data-testid="health-field">
                    <legend className="px-1 text-sm font-medium text-gray-700 dark:text-gray-200">Gesundheitsangaben (optional)</legend>
                    <textarea
                      value={formData.healthInfo}
                      maxLength={MAX_HEALTH_LENGTH}
                      onChange={(e) => setFormData({ ...formData, healthInfo: e.target.value })}
                      rows={2}
                      aria-label="Gesundheitsangaben"
                      placeholder="z. B. Hauttyp, Allergien, Medikamente"
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg focus:outline-none focus:ring-2 focus:ring-main-color"
                    />
                    <label className="flex items-start gap-2 text-xs text-gray-600 dark:text-gray-300">
                      <input
                        type="checkbox"
                        className="w-4 h-4 mt-0.5 accent-main-color"
                        checked={formData.healthConsent}
                        onChange={(e) => setFormData({ ...formData, healthConsent: e.target.checked })}
                      />
                      <span>{HEALTH_CONSENT_TEXT}</span>
                    </label>
                  </fieldset>
                )}

                {tenant?.hasPrivacyNotice && tenantSlug && (
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    <a
                      href={`/${tenantSlug}/datenschutz`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline hover:text-main-color"
                    >
                      Datenschutzhinweis für Kunden
                    </a>{" "}
                    – vor dem Speichern bitte darauf hinweisen.
                  </p>
                )}

                {selectedAreas.length > 0 && (
                  <div className="bg-gray-50 dark:bg-gray-800 p-3 rounded-lg">
                    <p className="text-sm font-medium text-gray-700 dark:text-gray-200 mb-2">
                      Gewählte {vocab.terms.items}:
                    </p>
                    <ul className="text-sm text-gray-600 dark:text-gray-400 space-y-0.5">
                      {selectedAreas.map((area, index) => (
                        <li key={index}>
                          • {area.name} — {formatEuro(area.price)}
                        </li>
                      ))}
                    </ul>
                    <p className="text-sm font-bold mt-2 text-gray-800 dark:text-gray-100">
                      Gesamt: {formatEuro(totalPrice)}
                    </p>
                  </div>
                )}

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-2 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                  >
                    <X size={16} />
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2 bg-main-color text-white rounded-lg hover:opacity-90 disabled:opacity-50 transition-colors"
                  >
                    <UserPlus size={16} />
                    {loading ? "Speichern..." : "Kunde speichern"}
                  </button>
                </div>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={errorDialog.open}
        onOpenChange={(open) => setErrorDialog({ open, message: open ? errorDialog.message : "" })}
        title="Hinweis"
        description={errorDialog.message}
        confirmLabel="OK"
        cancelLabel=""
        variant="warning"
        icon={<AlertCircle size={20} />}
        onConfirm={() => setErrorDialog({ open: false, message: "" })}
      />
    </>
  );
};

export default CustomerDialog;
