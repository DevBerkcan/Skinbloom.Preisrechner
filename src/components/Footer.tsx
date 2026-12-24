import { SELECTED_TYPE } from "@/app/types/types";
import { useEffect, useState } from "react";
import { CreditCard, ChevronDown, ChevronUp, TrendingDown, Sparkles, UserPlus } from "lucide-react";
import CustomerDialog from "./CustomerDialog";
import { formatDiscountInput, nextTierHint, parseDiscountInput, sanitizeDiscountInput, singlePrice } from "@/lib/pricing";
import { formatEuro } from "@/lib/format";
import { FinancingConfig, financingOffer, financingTermsLine, formatCents } from "@/lib/financing";
import { useTenant, useVocabulary } from "./TenantContext";
import { DEFAULT_RULES, fromCents, type QuoteRules, type RecurringTotal } from "@/lib/quote";
import { countLabel } from "@/lib/terms";
import { INTERVAL_ADJECTIVE } from "@/lib/lineText";

/** Rabatt 0–100 %: keine führenden Nullen, Komma erlaubt, ungültige Werte werden nicht übernommen. */
export function DiscountInput({ value, onChange, max = 100 }: { value: number; onChange: (v: number) => void; max?: number }) {
  const [text, setText] = useState(value ? formatDiscountInput(value) : "");
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    // Von außen geändert (Zurücksetzen, Vergleich laden)
    setText((current) => (parseDiscountInput(current) === value ? current : value ? formatDiscountInput(value) : ""));
  }, [value]);
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={max < 100 ? `Rabatt in Prozent (höchstens ${formatDiscountInput(max)} %)` : "Rabatt in Prozent"}
      title={max < 100 ? `Ihr Höchstrabatt: ${formatDiscountInput(max)} %` : undefined}
      aria-invalid={invalid}
      value={text}
      placeholder="0"
      onChange={(e) => {
        const next = sanitizeDiscountInput(e.target.value);
        const parsed = parseDiscountInput(next);
        const allowed = parsed !== null && parsed <= max;
        setText(next);
        setInvalid(!allowed);
        if (allowed) onChange(parsed);
      }}
      onBlur={() => {
        setText(value ? formatDiscountInput(value) : "");
        setInvalid(false);
      }}
      className={`w-16 text-gray-800 dark:text-gray-100 border ${invalid ? "border-red-500" : "border-gray-300 dark:border-gray-600"} dark:bg-gray-800 px-2 py-1 rounded-lg text-center text-sm focus:ring-2 focus:ring-main-color focus:border-transparent`}
    />
  );
}

/**
 * Ratenbeispiele nur bei vollständig konfigurierter Finanzierung des Mandanten.
 * Ohne Konfiguration wird nichts angezeigt – auch kein "Jetzt finanzieren".
 */
export const FinancingCalculator = ({ total, financing }: { total: number; financing?: FinancingConfig | null }) => {
  const [showFinancing, setShowFinancing] = useState(false);
  if (!financing) return null;
  const offer = financingOffer(total, financing);
  if (!offer) return null;

  if (offer.kind === "below-minimum") {
    return (
      <p data-testid="financing" className="mt-3 border-t border-main-color/30 pt-3 text-xs text-gray-500 dark:text-gray-400">
        Finanzierung über {financing.provider} ab {formatCents(offer.minAmountCents)} möglich.
      </p>
    );
  }

  return (
    <div data-testid="financing" className="mt-3 border-t border-main-color/30 pt-3 space-y-2">
      <button
        onClick={() => setShowFinancing(!showFinancing)}
        aria-expanded={showFinancing}
        className="flex items-center gap-2 text-sm font-medium text-main-color hover:opacity-80 w-full justify-between"
      >
        <span className="flex items-center gap-2">
          <CreditCard size={16} />
          Finanzierung über {financing.provider}
        </span>
        {showFinancing ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {showFinancing && (
        <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3 text-sm max-h-[40vh] overflow-y-auto">
          <p className="font-medium mb-2 text-gray-700 dark:text-gray-200">Beispielrechnung:</p>
          <table className="w-full text-gray-700 dark:text-gray-200">
            <thead>
              <tr className="text-xs text-gray-500 dark:text-gray-400">
                <th className="text-left font-normal">Laufzeit</th>
                <th className="text-right font-normal">Monatsrate</th>
                <th className="text-right font-normal">Gesamtbetrag</th>
              </tr>
            </thead>
            <tbody>
              {offer.examples.map((e) => (
                <tr key={e.months}>
                  <td>{e.months} Monate</td>
                  <td className="text-right font-semibold">{formatCents(e.monthlyCents)}</td>
                  <td className="text-right">{formatCents(e.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-gray-600 dark:text-gray-300 mt-2">{financingTermsLine(financing, offer.amountCents)}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 whitespace-pre-line">{financing.legalText}</p>
        </div>
      )}

      <a
        href={financing.url}
        target="_blank"
        rel="noopener noreferrer"
        className="block w-full text-center px-4 py-2.5 rounded-lg bg-secondary-color text-white font-semibold min-h-[44px] hover:opacity-90 hover:shadow-lg transition-all duration-200 active:scale-95"
      >
        Jetzt finanzieren
      </a>
    </div>
  );
};

const Footer = ({
  selectedItems,
  subtotal,
  discountPercent,
  total,
  setDiscountPercent,
  currentGender,
  singleTotal,
  quantities,
  recurring = [],
  priceFrom = false,
  rules = DEFAULT_RULES,
}: {
  selectedItems: SELECTED_TYPE[];
  quantities?: Record<string, number>;
  /** wiederkehrende Summen aus dem Rechenkern */
  recurring?: RecurringTotal[];
  /** Gesamtbetrag ist ein "ab"-Betrag */
  priceFrom?: boolean;
  rules?: QuoteRules;
  /** Summe der Einzelpreise aus dem Rechenkern */
  singleTotal?: number;
  setDiscountPercent: React.Dispatch<React.SetStateAction<number>>;
  subtotal: number;
  discountPercent: number;
  total: number;
  currentGender?: string;
}) => {
  const tenant = useTenant();
  const vocab = useVocabulary();
  const maxDiscount = tenant?.viewer?.maxDiscount ?? 100;
  // Gespeicherter Rabatt über dem Höchstrabatt der Rolle (z. B. aus einer früheren Sitzung) → kappen
  useEffect(() => {
    if (discountPercent > maxDiscount) setDiscountPercent(maxDiscount);
  }, [discountPercent, maxDiscount, setDiscountPercent]);
  const singleItemsPricingValue = singleTotal ?? selectedItems.reduce((acc, item) => acc + singlePrice(item.treatment), 0);
  const tierHint = nextTierHint(selectedItems.map((item) => item.treatment), rules);
  const from = priceFrom ? "ab " : "";

  const discountOnSelectingMore = singleItemsPricingValue
    ? (100 * (singleItemsPricingValue - subtotal)) / singleItemsPricingValue
    : 0;

  const [showDetails, setShowDetails] = useState(false);

  return (
    <div className="fixed bottom-0 left-0 right-0 bg-white dark:bg-gray-900 border-t-2 border-main-color shadow-2xl">
      <div className="max-w-7xl mx-auto px-4 md:px-6 py-2 sm:py-3 max-h-[70vh] overflow-y-auto">
        {/* Mobil eingeklappt: nur Summe und Hauptaktion; Details per Knopf */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-4 items-center">

          {/* Left: Price Breakdown */}
          <div className="sm:col-span-1">
            <div id="price-details" className={`space-y-1.5 text-sm ${showDetails ? "block" : "hidden"} sm:block`}>
              <div className="flex justify-between text-gray-500 dark:text-gray-400">
                <span>Einzelpreise:</span>
                <span className="font-medium">{formatEuro(singleItemsPricingValue)}</span>
              </div>
              {subtotal !== singleItemsPricingValue && (
                <div className="flex justify-between text-gray-500 dark:text-gray-400">
                  <span>Paketpreis:</span>
                  <span className="text-main-color font-semibold">
                    {formatEuro(subtotal)}{" "}
                    <span className="text-xs opacity-70">(-{discountOnSelectingMore.toFixed(0)}%)</span>
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center gap-2">
                <span className="text-gray-500 dark:text-gray-400 shrink-0">Rabatt:</span>
                <div className="flex items-center gap-1">
                  <DiscountInput value={discountPercent} onChange={setDiscountPercent} max={maxDiscount} />
                  <span className="text-gray-500 dark:text-gray-400">%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Center: Total */}
          <div className="sm:col-span-1">
            <div className="bg-main-color/5 dark:bg-main-color/10 px-3 py-2 sm:p-3 rounded-xl border-l-4 border-main-color flex sm:block items-center justify-between gap-2">
              <div>
              <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-medium">Gesamtbetrag</p>
              <p data-testid="total" className="text-2xl sm:text-3xl md:text-4xl font-bold text-main-color leading-tight">
                {from}{formatEuro(total)}
              </p>
              {recurring.map((r) => (
                <p key={r.interval} data-testid={`recurring-${r.interval}`} className="text-sm font-semibold text-main-color">
                  zzgl. {INTERVAL_ADJECTIVE[r.interval]} {from}{formatEuro(fromCents(r.totalCents))}
                </p>
              ))}
              </div>
              <button
                onClick={() => setShowDetails(!showDetails)}
                aria-expanded={showDetails}
                aria-controls="price-details"
                className="sm:hidden flex items-center gap-1 text-sm font-medium text-main-color min-h-[44px] px-2"
              >
                Details
                {showDetails ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
              </button>
              {singleItemsPricingValue > total && selectedItems.length > 0 && (
                <div className="hidden sm:inline-flex items-center gap-1 mt-1.5 bg-green-500 text-white text-xs font-semibold px-2 py-0.5 rounded-full">
                  <Sparkles size={10} />
                  <span>Du sparst {formatEuro(singleItemsPricingValue - total)}</span>
                  <TrendingDown size={10} />
                </div>
              )}
            </div>
          </div>

          {/* Right: Actions */}
          <div className="sm:col-span-1 space-y-2">
            {/* Nur wenn die nächste Staffelstufe die Auswahl wirklich günstiger macht */}
            {tierHint && (
              <p data-testid="tier-hint" className={`text-xs text-center text-secondary-color font-medium ${showDetails ? "block" : "hidden"} sm:block`}>
                Noch {countLabel(vocab.terms, tierHint.missing)} bis zum Staffelpreis –
                spart {formatEuro(tierHint.savings)} bei der bisherigen Auswahl
              </p>
            )}

            {selectedItems.length > 0 && (
              <CustomerDialog
                currentGender={currentGender}
                selectedAreas={selectedItems.map((item) => ({
                  name: item.treatment.name,
                  price: item.price,
                }))}
                serviceIds={selectedItems.map((item) => item.id)}
                quantities={quantities}
                totalPrice={total}
                subtotal={subtotal}
                discountPercent={discountPercent}
                onSave={(customer) => {
                  console.log("Kunde gespeichert:", customer);
                }}
                triggerClassName="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-main-color text-white font-semibold min-h-[44px] hover:opacity-90 hover:shadow-lg transition-all duration-200 active:scale-95"
                triggerLabel="Kunde hinzufügen"
              />
            )}

            <div className={`${showDetails ? "block" : "hidden"} sm:block`}>
              <FinancingCalculator total={total} financing={tenant?.financing} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Footer;
