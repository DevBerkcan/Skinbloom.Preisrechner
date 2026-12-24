"use client";
import React, { useMemo, useState } from "react";
import Navbar from "./Navbar";
import {
  Gender,
  GenderPricingData,
  PRICING_TYPE,
  SELECTED_TYPE,
  Treatment,
  COMPARISON_ITEM,
} from "@/app/types/types";
import Footer from "./Footer";
import PricingTable from "./PricingTable";
import CustomerDialog from "./CustomerDialog";
import QuickNotes from "./QuickNotes";
import ComparisonManager from "./ComparisonManager";
import { ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { useLocalStorage, useSessionStorage } from "@/hooks/useLocalStorage";
import { RotateCcw } from "lucide-react";
import { TenantProvider } from "./TenantContext";
import type { FinancingConfig } from "@/lib/financing";
import { packageAdvice, quoteFor, singlePrice, switchToPackage } from "@/lib/pricing";
import { fromCents, rulesFor } from "@/lib/quote";
import { PackageAdviceBanner } from "./PackageAdviceBanner";
import { DEFAULT_VOCABULARY, dimensionValues, type Vocabulary } from "@/lib/terms";
import { indexConditions, sanitizeSelection, toggleSelection, type Condition } from "@/lib/conditions";
import { clampQuantity, isValidQuantity } from "@/lib/quantity";

export interface TenantConfig {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  mainColor: string;
  secondaryColor: string;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  /** Nur gesetzt, wenn eingeschaltet und vollständig konfiguriert */
  financing?: FinancingConfig | null;
  /** Gesundheitsfeld (mit Einwilligung) im Kundenformular */
  healthFieldEnabled?: boolean;
  /** Mandant hat einen Datenschutzhinweis hinterlegt (/[slug]/datenschutz) */
  hasPrivacyNotice?: boolean;
  /** Begriffe, Dimension, Staffelgrenzen (Phase 4); fehlt = Beauty-Standard */
  vocabulary?: Vocabulary;
  /** Bedingungen zwischen Leistungen */
  conditions?: Condition[];
  /** Angemeldeter Zugang: Rolle und Höchstrabatt (Phase 5) */
  viewer?: Viewer;
  /** Einrichtungsassistent noch nicht abgeschlossen */
  setupPending?: boolean;
}

export interface Viewer {
  role: "superadmin" | "owner" | "staff";
  maxDiscount: number;
}

interface HomeProps {
  tenant?: TenantConfig;
  pricingData?: GenderPricingData;
}

const Home = ({ tenant, pricingData: propPricingData }: HomeProps = {}) => {
  const slug = tenant?.slug ?? "default";
  const pricingData = propPricingData ?? {};

  const vocab = tenant?.vocabulary ?? DEFAULT_VOCABULARY;
  const rules = useMemo(() => rulesFor(vocab.tiers), [vocab.tiers]);
  const dims = dimensionValues(vocab.dimension);
  const conditions = useMemo(() => indexConditions(tenant?.conditions ?? []), [tenant?.conditions]);

  const [storedGender, setGender, genderLoaded] = useLocalStorage<Gender>(`${slug}-gender`, dims[0]);
  const gender = dims.includes(storedGender) ? storedGender : dims[0];
  const genderData = pricingData[gender] ?? {};
  const [discountPercent, setDiscountPercent, discountLoaded] = useLocalStorage<number>(`${slug}-discountPercent`, 0);
  const [selectedItems, setSelectedItems, itemsLoaded] = useLocalStorage<SELECTED_TYPE[]>(`${slug}-selectedItems`, []);
  const [sessionNotes, setSessionNotes, notesLoaded] = useSessionStorage<string[]>(`${slug}-sessionNotes`, []);
  const [comparisons, setComparisons, comparisonsLoaded] = useSessionStorage<COMPARISON_ITEM[]>(`${slug}-comparisons`, []);

  const [chosenCategory, setSelectedTreatment] = useState<string>(() => Object.keys(genderData)[0] ?? "");
  const selectedTreatment = chosenCategory in genderData ? chosenCategory : Object.keys(genderData)[0] ?? "";
  const [showAllTreatments, setShowAllTreatments] = useState<boolean>(false);
  /** Hinweis nach automatischen Änderungen durch Bedingungen */
  const [notice, setNotice] = useState<string | null>(null);

  const isLoaded = genderLoaded && discountLoaded && itemsLoaded && notesLoaded && comparisonsLoaded;

  const INITIAL_TREATMENTS_COUNT = 4;

  // Gespeicherte Auswahl (localStorage) immer gegen den aktuellen Katalog auflösen –
  // sonst rechnet der Browser nach einer Preisänderung mit alten Preisen weiter.
  const catalog = useMemo(
    () =>
      new Map(
        Object.entries(pricingData).flatMap(([g, byCategory]) =>
          Object.entries(byCategory).flatMap(([category, list]) => list.map((t) => [t.id, { treatment: t, category, gender: g }] as const))
        )
      ),
    [pricingData]
  );
  const nameOf = (id: string) => catalog.get(id)?.treatment.name ?? "Leistung";
  const known = selectedItems.filter((i) => catalog.has(i.id));
  const allowed = new Set(sanitizeSelection(known.map((i) => i.id), conditions));
  const currentItems = known
    .filter((i) => allowed.has(i.id))
    .map((i) => {
      const treatment = catalog.get(i.id)!.treatment;
      const limits = treatment.quantity;
      const quantity =
        treatment.priceType === "quantity" && limits
          ? isValidQuantity(i.quantity, limits) ? i.quantity : clampQuantity(i.quantity ?? limits.min, limits)
          : undefined;
      return { ...i, treatment, quantity };
    });

  const itemFor = (id: string, quantity?: number): SELECTED_TYPE => {
    const entry = catalog.get(id)!;
    return {
      id,
      gender: entry.gender,
      area: entry.category,
      treatment: entry.treatment,
      selectedTreatment: entry.category,
      price: singlePrice(entry.treatment),
      ...(entry.treatment.quantity ? { quantity: quantity ?? entry.treatment.quantity.min } : {}),
    };
  };

  /** An- oder abwählen – Bedingungen (erfordert, schließt aus, nur sichtbar wenn) gelten sofort. */
  const addItemToCart = (treatment: Treatment) => {
    const ids = currentItems.map((i) => i.id);
    const available = new Set([...catalog.entries()].filter(([, e]) => e.gender === gender).map(([id]) => id));
    for (const id of ids) available.add(id);
    const result = toggleSelection(ids, treatment.id, conditions, available, nameOf);
    if (result.blocked) {
      setNotice(result.blocked);
      return;
    }
    const byId = new Map<string, SELECTED_TYPE>(currentItems.map((i) => [i.id, i]));
    setSelectedItems(result.selection.map((id): SELECTED_TYPE => byId.get(id) ?? itemFor(id)));
    const parts = [
      result.added.length > 0 ? `Automatisch hinzugefügt: ${result.added.map(nameOf).join(", ")}` : "",
      result.removed.length > 0 ? `Entfernt: ${result.removed.map(nameOf).join(", ")}` : "",
    ].filter(Boolean);
    setNotice(parts.length > 0 ? parts.join(" · ") : null);
  };

  const setQuantity = (id: string, quantity: number) =>
    setSelectedItems(currentItems.map((i) => (i.id === id ? { ...i, quantity } : i)));

  // Rechenkern (Cent) – dieselbe Funktion nutzt der Server beim Speichern und Versenden.
  // Alle Pakete mit ihrer Kategorie (für Hinweise und den Wechsel zum Paket)
  const packageCatalog = [...catalog.values()].filter((e) => e.treatment.package);
  const advice = packageAdvice(
    currentItems.map((i) => i.treatment),
    packageCatalog.map((p) => p.treatment),
    rules
  );

  const switchSelectionToPackage = (pkg: Treatment) => {
    const keep = new Set(switchToPackage(currentItems.map((i) => i.treatment), pkg).map((t) => t.id));
    const items: SELECTED_TYPE[] = currentItems.filter((i) => keep.has(i.id));
    if (!items.some((i) => i.id === pkg.id)) items.push(itemFor(pkg.id));
    setSelectedItems(items);
  };

  const quote = quoteFor(
    currentItems.map((i) => ({ treatment: i.treatment, category: i.area, quantity: i.quantity })),
    discountPercent,
    rules
  );
  const pricedItems = currentItems.map((item, index) => ({ ...item, price: fromCents(quote.lines[index].unitCents) }));
  const subtotal = fromCents(quote.subtotalCents);
  const total = fromCents(quote.totalCents);
  const singleTotal = fromCents(quote.singleTotalCents);
  const quantities = Object.fromEntries(currentItems.filter((i) => i.quantity !== undefined).map((i) => [i.id, i.quantity!]));

  const saveComparison = () => {
    if (selectedItems.length === 0) return;

    const newComparison: COMPARISON_ITEM = {
      id: Date.now().toString(),
      timestamp: Date.now(),
      selectedItems: [...pricedItems],
      subtotal,
      total,
      discountPercent,
      label: `Variante ${comparisons.length + 1}`,
    };
    setComparisons([...comparisons, newComparison]);
  };

  const loadComparison = (comparison: COMPARISON_ITEM) => {
    setSelectedItems(comparison.selectedItems);
    setDiscountPercent(comparison.discountPercent);
  };

  const deleteComparison = (id: string) => {
    setComparisons(comparisons.filter((c) => c.id !== id));
  };

  const clearAllComparisons = () => {
    setComparisons([]);
  };

  const handleReset = () => {
    setSelectedItems([]);
    setDiscountPercent(0);
    setSessionNotes([]);
    setComparisons([]);
    setNotice(null);
  };

  if (!isLoaded) {
    return (
      <div className="w-full h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-12 h-12 animate-spin text-main-color" />
          <p className="text-gray-600 dark:text-gray-400">Laden...</p>
        </div>
      </div>
    );
  }

  return (
    <TenantProvider value={tenant}>
    <div className="w-full bg-gray-50 dark:bg-gray-900 text-white overflow-hidden relative">
      <div className="min-h-[calc(100vh-0px)] overflow-auto pb-48 mb-0">

        <Navbar tenant={tenant} />
        <div className="max-w-7xl mx-auto px-4 md:px-6 lg:px-8 pt-4">
          <div className="flex justify-between flex-wrap gap-4 mb-6">
            {vocab.dimension ? (
              <div className="flex gap-3 flex-wrap" role="group" aria-label={vocab.dimension.label}>
                {vocab.dimension.options.map((g) => (
                  <button
                    key={g}
                    aria-pressed={gender === g}
                    onClick={() => {
                      setGender(g);
                      setSelectedTreatment(Object.keys(pricingData[g] ?? {})[0] ?? "");
                    }}
                    className={`px-6 py-2.5 rounded-lg font-semibold min-h-[44px] transition-all duration-200 active:scale-95 ${gender === g
                      ? "bg-main-color text-white shadow-lg ring-2 ring-main-color ring-offset-2"
                      : "bg-white dark:bg-gray-800 text-main-color border-2 border-main-color hover:bg-main-color/10 hover:shadow-md"
                      }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            ) : (
              <div />
            )}

            <div className="flex gap-3 flex-wrap">
              <ComparisonManager
                selectedItems={pricedItems}
                subtotal={subtotal}
                total={total}
                discountPercent={discountPercent}
                comparisons={comparisons}
                onSaveComparison={saveComparison}
                onLoadComparison={loadComparison}
                onDeleteComparison={deleteComparison}
                onClearAllComparisons={clearAllComparisons}
              />
              <CustomerDialog
                currentGender={gender}
                selectedAreas={pricedItems.map((item) => ({
                  name: item.treatment.name,
                  price: item.price,
                }))}
                serviceIds={pricedItems.map((item) => item.id)}
                quantities={quantities}
                totalPrice={total}
                subtotal={subtotal}
                discountPercent={discountPercent}
                onSave={(customer) => {
                  console.log("Kunde gespeichert:", customer);
                  alert(`Kunde ${customer.firstName} ${customer.lastName} wurde gespeichert!`);
                }}
              />
              <QuickNotes
                notes={sessionNotes}
                onNotesChange={setSessionNotes}
              />
              <button
                className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gray-400 dark:bg-gray-700 text-sm text-white dark:text-gray-100 font-medium min-h-[44px] hover:bg-gray-500 dark:hover:bg-gray-600 hover:shadow-md transition-all duration-200 active:scale-95 no-print"
                onClick={handleReset}
              >
                <RotateCcw size={16} />
                Zurücksetzen
              </button>

            </div>
          </div>

          {(() => {
            const allTreatments = Object.keys(genderData);
            const visibleTreatments = showAllTreatments
              ? allTreatments
              : allTreatments.slice(0, INITIAL_TREATMENTS_COUNT);
            const hasMoreTreatments = allTreatments.length > INITIAL_TREATMENTS_COUNT;
            const hiddenCount = allTreatments.length - INITIAL_TREATMENTS_COUNT;

            return (
              <div className="mb-6">
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 md:gap-4">
                  {visibleTreatments.map((treatmentType) => (
                    <button
                      key={treatmentType}
                      onClick={() => setSelectedTreatment(treatmentType)}
                      className={`px-4 py-3 min-h-[48px] border-2 rounded-lg font-medium transition-all duration-200 active:scale-95 ${selectedTreatment === treatmentType
                        ? "bg-main-color text-white border-main-color shadow-lg scale-[1.02]"
                        : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:border-main-color hover:shadow-md hover:bg-gray-50 dark:hover:bg-gray-700"
                        }`}
                    >
                      {treatmentType.replace(/_/g, " ")}
                    </button>
                  ))}
                </div>

                {hasMoreTreatments && (
                  <button
                    onClick={() => setShowAllTreatments(!showAllTreatments)}
                    className="mt-3 w-full flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-main-color bg-main-color/5 hover:bg-main-color/10 rounded-lg transition-all duration-200"
                  >
                    {showAllTreatments ? (
                      <>
                        <span>Weniger anzeigen</span>
                        <ChevronUp size={18} />
                      </>
                    ) : (
                      <>
                        <span>Weitere {vocab.terms.categories} anzeigen ({hiddenCount})</span>
                        <ChevronDown size={18} />
                      </>
                    )}
                  </button>
                )}
              </div>
            );
          })()}
        </div>

        <div className="max-w-7xl mx-auto px-4 md:px-6 lg:px-8">
          <PackageAdviceBanner advice={advice} onSwitch={switchSelectionToPackage} />
          {notice && (
            <p role="status" data-testid="condition-notice" className="mb-3 rounded-lg border border-main-color/30 bg-main-color/5 px-4 py-2 text-sm text-gray-700 dark:text-gray-200">
              {notice}
            </p>
          )}
          <PricingTable
            selectedGender={gender}
            selectedTreatment={selectedTreatment}
            selectedItems={currentItems}
            addItemToCart={addItemToCart}
            pricingData={pricingData}
            conditions={conditions}
            nameOf={nameOf}
            onQuantity={setQuantity}
          />
        </div>
      </div>
      <Footer
        selectedItems={pricedItems}
        quantities={quantities}
        recurring={quote.recurring}
        priceFrom={quote.priceFrom}
        rules={rules}
        singleTotal={singleTotal}
        subtotal={subtotal}
        discountPercent={discountPercent}
        setDiscountPercent={setDiscountPercent}
        total={total}
        currentGender={gender}
      />
    </div>
    </TenantProvider>
  );
};

export default Home;
