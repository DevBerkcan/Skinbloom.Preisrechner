import React from "react";
import { Gender, GenderPricingData, SELECTED_TYPE, Treatment } from "@/app/types/types";
import { singlePrice, tierColumns, TIER_3, TIER_5, validPrice } from "@/lib/pricing";
import { formatEuro } from "@/lib/format";
import { useVocabulary } from "./TenantContext";
import { tierLabel } from "@/lib/terms";
import { isVisible, type ConditionIndex } from "@/lib/conditions";
import { INTERVAL_NOUN } from "@/lib/lineText";
import { QuantityInput } from "./QuantityInput";

/** Staffelpreis oder "–", wenn diese Leistung keinen hat. */
const TierCell = ({ value }: { value: unknown }) => {
  const price = validPrice(value);
  return (
    <td className="px-3 md:px-4 py-4 text-center hidden sm:table-cell">
      <span className="text-sm md:text-base font-semibold text-gray-600 dark:text-gray-400">
        {price !== undefined ? formatEuro(price) : <span aria-label="kein Staffelpreis">–</span>}
      </span>
    </td>
  );
};

/** Preis-Spalte je Preisart: "ab 49,00 €", "5,00 € / m²", "+20 %", "120,00 € / Monat". */
export function priceText(t: Treatment): string {
  if (t.priceType === "surcharge") {
    return t.surchargePercent ? `+${String(t.surchargePercent).replace(".", ",")} %` : `+${formatEuro(singlePrice(t))}`;
  }
  const p = singlePrice(t);
  if (p <= 0 && t.priceType !== "quantity") return "–";
  const unit = t.priceType === "quantity" ? ` / ${t.unit ?? "Einheit"}` : "";
  const interval = t.interval ? ` / ${INTERVAL_NOUN[t.interval]}` : "";
  return `${t.priceFrom ? "ab " : ""}${formatEuro(p)}${unit}${interval}`;
}

/** Kleine Zusatzzeile: Mindestpreis, Zuschlag-Basis, Bedingungen. */
function hints(t: Treatment, conditions: ConditionIndex | undefined, nameOf: (id: string) => string): string[] {
  const out: string[] = [];
  if (t.minPrice) out.push(`mindestens ${formatEuro(t.minPrice)}`);
  if (t.priceType === "surcharge" && t.surchargePercent) out.push("auf die übrigen einmaligen Leistungen");
  const req = conditions?.requires.get(t.id);
  if (req?.size) out.push(`nur mit ${[...req].map(nameOf).join(", ")}`);
  const exc = conditions?.excludes.get(t.id);
  if (exc?.size) out.push(`nicht mit ${[...exc].map(nameOf).join(", ")}`);
  return out;
}

const PricingTable = ({
  selectedItems,
  selectedGender,
  selectedTreatment,
  addItemToCart,
  pricingData,
  conditions,
  nameOf = (id) => id,
  onQuantity,
}: {
  selectedItems: SELECTED_TYPE[];
  selectedGender: Gender;
  selectedTreatment: string;
  addItemToCart: (treatment: Treatment, area: string) => void;
  pricingData?: GenderPricingData;
  conditions?: ConditionIndex;
  nameOf?: (id: string) => string;
  onQuantity?: (id: string, quantity: number) => void;
}) => {
  const vocab = useVocabulary();
  const data = pricingData || {};
  const allServicesByGender = data[selectedGender];
  const selectedIds = new Set(selectedItems.map((i) => i.id));
  // "Nur sichtbar, wenn …": ausgeblendet, solange keine Voraussetzung gewählt ist
  const treatments: Treatment[] = (allServicesByGender?.[selectedTreatment] ?? []).filter(
    (t) => !conditions || selectedIds.has(t.id) || isVisible(t.id, selectedIds, conditions)
  );

  // Spalten nur zeigen, wenn mindestens eine Leistung der Kategorie einen Staffelpreis hat.
  const columns = tierColumns(treatments);

  if (!treatments.length) {
    return (
      <p className="text-gray-500 dark:text-gray-400">
        In dieser Kategorie sind keine Leistungen hinterlegt.
      </p>
    );
  }

  const staffel = (t: Treatment) => !t.package && !t.priceType;

  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl shadow-lg overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-gray-800 dark:text-gray-100">
          <thead>
            <tr className="bg-main-color text-white">
              <th className="py-4 px-3 md:px-4 w-12"></th>
              <th className="py-4 px-3 md:px-4 text-left text-sm md:text-base font-semibold">
                {vocab.terms.item}
              </th>
              {columns.tier5 && (
                <th className="py-4 px-3 md:px-4 text-center text-sm md:text-base font-semibold hidden sm:table-cell">
                  {tierLabel(vocab.terms, vocab.tiers.tier5At)}
                </th>
              )}
              {columns.tier3 && (
                <th className="py-4 px-3 md:px-4 text-center text-sm md:text-base font-semibold hidden sm:table-cell">
                  {tierLabel(vocab.terms, vocab.tiers.tier3At)}
                </th>
              )}
              <th className="py-4 px-3 md:px-4 text-center text-sm md:text-base font-semibold">
                Einzelpreis
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {treatments.map((treatment: Treatment) => {
              const item = selectedItems.find((i) => i.id === treatment.id);
              const isSelected = Boolean(item);
              const extra = hints(treatment, conditions, nameOf);
              return (
                <tr
                  key={treatment.id}
                  data-service-id={treatment.id}
                  className={`min-h-[52px] transition-all duration-200 cursor-pointer ${isSelected
                      ? "bg-main-color/10 border-l-4 border-l-main-color"
                      : "hover:bg-main-color/5"
                    }`}
                  onClick={() => addItemToCart(treatment, selectedTreatment)}
                >
                  <td className="px-3 md:px-4 py-4 text-center">
                    <input
                      type="checkbox"
                      className="w-5 h-5 accent-main-color cursor-pointer transition-transform checked:scale-110"
                      checked={isSelected}
                      aria-label={`${treatment.name} auswählen`}
                      // Zeile reagiert ebenfalls auf Klicks – nicht doppelt umschalten
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => addItemToCart(treatment, selectedTreatment)}
                    />
                  </td>
                  <td className="px-3 md:px-4 py-4 font-medium text-sm md:text-base">
                    {treatment.name}
                    {treatment.isExample && (
                      <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 text-xs font-semibold">
                        Beispielpreis
                      </span>
                    )}
                    {treatment.package && (
                      <span className="block mt-1 text-xs font-normal text-gray-500 dark:text-gray-400">
                        <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-main-color/15 text-main-color font-semibold">
                          Paket{treatment.package.sessions > 1 ? ` · ${treatment.package.sessions} Sitzungen` : ""}
                        </span>
                        {treatment.package.itemNames.length > 0 && <>enthält: {treatment.package.itemNames.join(", ")}</>}
                      </span>
                    )}
                    {extra.length > 0 && (
                      <span className="block mt-1 text-xs font-normal text-gray-500 dark:text-gray-400">{extra.join(" · ")}</span>
                    )}
                    {isSelected && treatment.priceType === "quantity" && treatment.quantity && onQuantity && (
                      <span className="block mt-2" onClick={(e) => e.stopPropagation()}>
                        <QuantityInput
                          name={treatment.name}
                          unit={treatment.unit}
                          limits={treatment.quantity}
                          value={item?.quantity ?? treatment.quantity.min}
                          onChange={(q) => onQuantity(treatment.id, q)}
                        />
                      </span>
                    )}
                  </td>
                  {/* Pakete und andere Preisarten haben keine Staffel */}
                  {columns.tier5 && <TierCell value={staffel(treatment) ? treatment.pricing[TIER_5] : undefined} />}
                  {columns.tier3 && <TierCell value={staffel(treatment) ? treatment.pricing[TIER_3] : undefined} />}

                  <td className="px-3 md:px-4 py-4 text-center">
                    <span className="text-base md:text-lg font-bold text-secondary-color whitespace-nowrap">
                      {priceText(treatment)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default PricingTable;
