"use client";
import { useState, useEffect, useMemo, useRef, Fragment } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Plus, Trash2, Save, Loader2, Settings, SlidersHorizontal, ArrowUp, ArrowDown, Download, Upload, AlertTriangle, Languages, CheckCircle2 } from "lucide-react";
import { plausibilityWarnings, type PlausibilityWarning } from "@/lib/plausibility";
import { formatEuro } from "@/lib/format";
import { DEFAULT_VOCABULARY, dimensionValues, tierLabel, type Vocabulary } from "@/lib/terms";
import { CONDITION_KINDS, CONDITION_LABELS, type ConditionKind } from "@/lib/conditions";
import { INTERVALS, type Interval, type PriceType } from "@/lib/quote";
import { INTERVAL_ADJECTIVE } from "@/lib/lineText";
import { VocabularySettings } from "@/components/admin/VocabularySettings";

interface ServiceType {
  id: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

interface ServiceRow {
  id: string;
  gender: string;
  serviceTypeId: string;
  serviceType: ServiceType;
  name: string;
  priceArea5: number | null;
  priceArea3: number | null;
  priceSingle: number;
  sortOrder: number;
  isActive: boolean;
  isPackage: boolean;
  sessions: number;
  /** IDs der enthaltenen Leistungen (nur bei Paketen) */
  itemIds: string[];
  priceType: PriceType;
  unit: string | null;
  quantityMin: number | null;
  quantityMax: number | null;
  quantityStep: number | null;
  surchargePercent: number | null;
  minPrice: number | null;
  recurringInterval: Interval | null;
  priceFrom: boolean;
  isExample: boolean;
  /** eigene Bedingungen (Ausschlüsse anderer Leistungen auf diese ergänzt die Seite) */
  conditions: { kind: ConditionKind; targetId: string }[];
}

type ApiService = Omit<ServiceRow, "itemIds" | "conditions"> & {
  packageItems?: { serviceId: string }[];
  conditions?: { kind: ConditionKind; targetId: string }[];
};
const toRow = (s: ApiService): ServiceRow => ({
  ...s,
  itemIds: (s.packageItems ?? []).map((i) => i.serviceId),
  conditions: s.conditions ?? [],
});

const PRICE_TYPE_LABELS: Record<PriceType | "package", string> = {
  tiered: "Staffel",
  fixed: "Festpreis",
  quantity: "Menge × Einheit",
  surcharge: "Zuschlag",
  package: "Paket",
};

/** Bedingungen einer Leistung aus Sicht dieser Leistung (Ausschlüsse in beide Richtungen). */
function conditionsOf(service: ServiceRow, all: ServiceRow[]): Record<ConditionKind, string[]> {
  const out: Record<ConditionKind, string[]> = { requires: [], excludes: [], showIf: [] };
  for (const c of service.conditions) out[c.kind].push(c.targetId);
  for (const other of all) {
    if (other.id === service.id) continue;
    if (other.conditions.some((c) => c.kind === "excludes" && c.targetId === service.id) && !out.excludes.includes(other.id)) {
      out.excludes.push(other.id);
    }
  }
  return out;
}

/** Felder, die das gesammelte Speichern überträgt. Paket-Angaben speichert der Paket-Editor. */
const EDITABLE = ["name", "priceArea5", "priceArea3", "priceSingle", "sortOrder", "isActive"] as const;
type Snapshot = Pick<ServiceRow, (typeof EDITABLE)[number]>;
const snapshot = (s: ServiceRow): Snapshot => ({
  name: s.name,
  priceArea5: s.priceArea5,
  priceArea3: s.priceArea3,
  priceSingle: s.priceSingle,
  sortOrder: s.sortOrder,
  isActive: s.isActive,
});
const isDirty = (s: ServiceRow, saved: Snapshot | undefined) => !saved || EDITABLE.some((k) => s[k] !== saved[k]);

interface FieldChange { field: string; from: string | number | boolean | null; to: string | number | boolean | null }
interface ImportPreview {
  applied: boolean;
  updates: { line: number; id: string; name: string; changes: FieldChange[] }[];
  creates: { line: number; name: string; gender: string; serviceTypeName: string; priceSingle: number }[];
  unchanged: number;
  errors: { line: number; message: string }[];
  warnings: PlausibilityWarning[];
  error?: string;
}
const FIELD_LABEL: Record<string, string> = {
  name: "Name", priceArea5: "Staffel 2", priceArea3: "Staffel 1", priceSingle: "Einzelpreis", sortOrder: "Reihenfolge", isActive: "Aktiv",
  priceType: "Preisart", unit: "Einheit", quantityMin: "Menge min", quantityMax: "Menge max", quantityStep: "Schritt",
  surchargePercent: "Zuschlag %", minPrice: "Mindestpreis", recurringInterval: "Intervall", priceFrom: "ab-Preis",
};
const showValue = (field: string, v: FieldChange["to"]) =>
  v === null ? "–" : typeof v === "boolean" ? (v ? "ja" : "nein") : field.startsWith("price") && typeof v === "number" ? formatEuro(v) : String(v);

export default function AdminServicesPage() {
  const params = useParams();
  const slug = params.slug as string;
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [serviceTypes, setServiceTypes] = useState<ServiceType[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [vocab, setVocab] = useState<Vocabulary>(DEFAULT_VOCABULARY);
  const [showVocabulary, setShowVocabulary] = useState(false);
  const [filter, setFilter] = useState({ gender: "Frau", serviceTypeId: "" });
  const [showAddForm, setShowAddForm] = useState(false);
  const [showTypeManager, setShowTypeManager] = useState(false);
  const [newService, setNewService] = useState({
    gender: "Frau",
    serviceTypeId: "",
    name: "",
    priceArea5: "",
    priceArea3: "",
    priceSingle: "",
  });
  const [newServiceTypeName, setNewServiceTypeName] = useState("");
  const [addingType, setAddingType] = useState(false);
  const [packageEditorFor, setPackageEditorFor] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{ id: string; message: string } | null>(null);
  const [saved, setSaved] = useState<Record<string, Snapshot>>({});
  const [bulkSaving, setBulkSaving] = useState(false);
  const [bulkMessage, setBulkMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importCsv, setImportCsv] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const dirtyRows = useMemo(() => services.filter((s) => isDirty(s, saved[s.id])), [services, saved]);
  const hasUnsaved = dirtyRows.length > 0;
  const tierLabels = useMemo(() => {
    const legacy = vocab.terms.tierUnits === "Areale";
    return {
      tier3: legacy ? `ab ${vocab.tiers.tier3At} Arealen` : tierLabel(vocab.terms, vocab.tiers.tier3At),
      tier5: legacy ? `ab ${vocab.tiers.tier5At} Arealen` : tierLabel(vocab.terms, vocab.tiers.tier5At),
    };
  }, [vocab]);
  const warnings = useMemo(() => plausibilityWarnings(services, tierLabels), [services, tierLabels]);
  const dims = dimensionValues(vocab.dimension);
  const exampleCount = services.filter((s) => s.isExample).length;
  const warningsById = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const w of warnings) m.set(w.serviceId, [...(m.get(w.serviceId) ?? []), w.message]);
    return m;
  }, [warnings]);

  // Warnung beim Verlassen der Seite mit ungespeicherten Änderungen
  useEffect(() => {
    if (!hasUnsaved) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    // Client-Navigation (Links, Navbar) löst kein beforeunload aus – daher Klicks abfangen.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      if (!confirm("Es gibt ungespeicherte Änderungen. Seite trotzdem verlassen?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClick, true);
    };
  }, [hasUnsaved]);

  useEffect(() => {
    fetchAll();
  }, [slug]);

  const applyVocabulary = (v: Vocabulary) => {
    setVocab(v);
    const values = dimensionValues(v.dimension);
    setFilter((f) => (values.includes(f.gender) ? f : { gender: values[0], serviceTypeId: "" }));
    setNewService((n) => (values.includes(n.gender) ? n : { ...n, gender: values[0] }));
  };

  const fetchAll = async () => {
    setLoading(true);
    const [servicesRes, typesRes, vocabRes] = await Promise.all([
      fetch(`/api/tenants/${slug}/services`),
      fetch(`/api/tenants/${slug}/service-types`),
      fetch(`/api/tenants/${slug}/vocabulary`),
    ]);
    if (servicesRes.ok) applyLoaded(((await servicesRes.json()) as ApiService[]).map(toRow));
    if (typesRes.ok) setServiceTypes(await typesRes.json());
    if (vocabRes.ok) applyVocabulary((await vocabRes.json()).vocabulary);
    setLoading(false);
  };

  /** Beispielpreise bestätigen (ohne Preisänderung) */
  const confirmExamples = async (ids: string[]) => {
    if (ids.length === 0) return;
    if (hasUnsaved) {
      alert("Bitte zuerst die ungespeicherten Änderungen speichern.");
      return;
    }
    const res = await fetch(`/api/tenants/${slug}/services`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ changes: ids.map((id) => ({ id, isExample: false })) }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      applyLoaded((data.services as ApiService[]).map(toRow));
      setBulkMessage({ kind: "ok", text: `${ids.length} Preis${ids.length === 1 ? "" : "e"} als geprüft übernommen.` });
    } else setBulkMessage({ kind: "error", text: data.error || "Bestätigen fehlgeschlagen" });
  };

  const fetchServiceTypes = async () => {
    const res = await fetch(`/api/tenants/${slug}/service-types`);
    if (res.ok) setServiceTypes(await res.json());
  };

  const applyLoaded = (rows: ServiceRow[]) => {
    setServices(rows);
    setSaved(Object.fromEntries(rows.map((r) => [r.id, snapshot(r)])));
  };

  const saveAll = async () => {
    if (!hasUnsaved) return;
    setBulkSaving(true);
    setBulkMessage(null);
    const res = await fetch(`/api/tenants/${slug}/services`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ changes: dirtyRows.map((s) => ({ id: s.id, ...snapshot(s) })) }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      // Ungespeicherte Paket-Entwürfe bleiben erhalten, alles andere kommt frisch vom Server.
      const fresh = new Map((data.services as ApiService[]).map((s) => [s.id, toRow(s)]));
      setServices((all) => all.map((s) => {
        const f = fresh.get(s.id);
        return f ? { ...s, ...snapshot(f) } : s;
      }));
      setSaved(Object.fromEntries([...fresh.values()].map((r) => [r.id, snapshot(r)])));
      const n = (data.warnings as PlausibilityWarning[]).length;
      setBulkMessage({
        kind: "ok",
        text: `${dirtyRows.length} Änderung${dirtyRows.length === 1 ? "" : "en"} gespeichert.` +
          (n > 0 ? ` ${n} Plausibilitätshinweis${n === 1 ? "" : "e"} – bitte prüfen (gelb markiert).` : ""),
      });
    } else {
      setBulkMessage({ kind: "error", text: data.error || "Speichern fehlgeschlagen – nichts wurde übernommen." });
    }
    setBulkSaving(false);
  };

  /** Verschiebt eine Leistung innerhalb ihrer Gruppe und nummeriert die Gruppe neu. */
  const move = (service: ServiceRow, direction: -1 | 1) => {
    const group = services
      .filter((s) => s.gender === service.gender && s.serviceTypeId === service.serviceTypeId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const from = group.findIndex((s) => s.id === service.id);
    const to = from + direction;
    if (to < 0 || to >= group.length) return;
    [group[from], group[to]] = [group[to], group[from]];
    const order = new Map(group.map((s, i) => [s.id, i + 1]));
    setServices((all) => all.map((s) => (order.has(s.id) ? { ...s, sortOrder: order.get(s.id)! } : s)));
  };

  const previewImport = async (file: File) => {
    if (hasUnsaved) {
      alert("Bitte zuerst die ungespeicherten Änderungen speichern.");
      return;
    }
    const csv = await file.text();
    setImporting(true);
    const res = await fetch(`/api/tenants/${slug}/services/csv`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv }),
    });
    const data = await res.json().catch(() => ({}));
    setImporting(false);
    if (!res.ok) {
      setBulkMessage({ kind: "error", text: data.error || "Import fehlgeschlagen" });
      return;
    }
    setImportCsv(csv);
    setImportPreview(data);
  };

  const applyImportFile = async () => {
    if (!importCsv) return;
    setImporting(true);
    const res = await fetch(`/api/tenants/${slug}/services/csv`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv: importCsv, apply: true }),
    });
    const data = await res.json().catch(() => ({}));
    setImporting(false);
    if (res.ok) {
      setImportPreview(null);
      setImportCsv(null);
      setBulkMessage({ kind: "ok", text: `Import übernommen: ${data.updates.length} geändert, ${data.creates.length} neu.` });
      await fetchAll();
    } else {
      setImportPreview(data.updates ? data : importPreview);
      setBulkMessage({ kind: "error", text: data.error || "Import fehlgeschlagen" });
    }
  };

  const patchService = (id: string, patch: Partial<ServiceRow>) =>
    setServices((all) => all.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  const updateService = async (service: ServiceRow) => {
    setSaving(service.id);
    setSaveError(null);
    const res = await fetch(`/api/tenants/${slug}/services`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: service.id,
        gender: service.gender,
        serviceTypeId: service.serviceTypeId,
        name: service.name,
        priceArea5: service.priceArea5,
        priceArea3: service.priceArea3,
        priceSingle: service.priceSingle,
        sortOrder: service.sortOrder,
        isActive: service.isActive,
        isPackage: service.isPackage,
        sessions: service.sessions,
        itemIds: service.isPackage ? service.itemIds : [],
        priceType: service.isPackage ? "tiered" : service.priceType,
        unit: service.unit,
        quantityMin: service.quantityMin,
        quantityMax: service.quantityMax,
        quantityStep: service.quantityStep,
        surchargePercent: service.surchargePercent,
        minPrice: service.minPrice,
        recurringInterval: service.recurringInterval,
        priceFrom: service.priceFrom,
        conditions: conditionsOf(service, services),
      }),
    });
    if (res.ok) {
      // Bedingungen betreffen auch andere Leistungen (Ausschlüsse) – daher alles neu laden
      const fresh = await fetch(`/api/tenants/${slug}/services`);
      if (fresh.ok) {
        const rows = ((await fresh.json()) as ApiService[]).map(toRow);
        const dirty = new Map(services.filter((s) => s.id !== service.id && isDirty(s, saved[s.id])).map((s) => [s.id, s]));
        setServices(rows.map((r) => (dirty.has(r.id) ? { ...r, ...snapshot(dirty.get(r.id)!) } : r)));
        setSaved(Object.fromEntries(rows.map((r) => [r.id, snapshot(r)])));
      }
      setPackageEditorFor(null);
    } else {
      const data = await res.json().catch(() => ({}));
      setSaveError({ id: service.id, message: data.error || "Speichern fehlgeschlagen" });
    }
    setSaving(null);
  };

  const deleteService = async (id: string) => {
    if (!confirm("Diesen Service wirklich löschen?")) return;
    await fetch(`/api/tenants/${slug}/services?id=${id}`, { method: "DELETE" });
    setServices((all) => all.filter((s) => s.id !== id));
  };

  const addService = async () => {
    const res = await fetch(`/api/tenants/${slug}/services`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gender: newService.gender,
        serviceTypeId: newService.serviceTypeId,
        name: newService.name,
        priceArea5: newService.priceArea5 ? parseFloat(newService.priceArea5) : null,
        priceArea3: newService.priceArea3 ? parseFloat(newService.priceArea3) : null,
        priceSingle: parseFloat(newService.priceSingle) || 0,
        sortOrder:
          Math.max(0, ...services
            .filter((s) => s.gender === newService.gender && s.serviceTypeId === newService.serviceTypeId)
            .map((s) => s.sortOrder)) + 1,
      }),
    });
    if (res.ok) {
      const row = toRow(await res.json());
      setServices((all) => [...all, row]);
      setSaved((all) => ({ ...all, [row.id]: snapshot(row) }));
      setShowAddForm(false);
      setNewService({ gender: newService.gender, serviceTypeId: "", name: "", priceArea5: "", priceArea3: "", priceSingle: "" });
    }
  };

  const addServiceType = async () => {
    if (!newServiceTypeName) return;
    setAddingType(true);
    const res = await fetch(`/api/tenants/${slug}/service-types`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newServiceTypeName, sortOrder: serviceTypes.length }),
    });
    if (res.ok) {
      setNewServiceTypeName("");
      await fetchServiceTypes();
    }
    setAddingType(false);
  };

  const deleteServiceType = async (id: string) => {
    if (hasUnsaved) {
      alert("Bitte zuerst die ungespeicherten Änderungen speichern.");
      return;
    }
    if (!confirm(`${vocab.terms.category} löschen? Alle zugehörigen Leistungen werden ebenfalls gelöscht.`)) return;
    await fetch(`/api/tenants/${slug}/service-types?id=${id}`, { method: "DELETE" });
    await fetchAll();
  };

  /** Bedingungen im Entwurf ändern (gespeichert wird mit „Details speichern“). */
  const setConditions = (service: ServiceRow, kind: ConditionKind, ids: string[]) => {
    setServices((all) =>
      all.map((s) => {
        if (s.id === service.id) {
          return { ...s, conditions: [...s.conditions.filter((c) => c.kind !== kind), ...ids.map((targetId) => ({ kind, targetId }))] };
        }
        // Ausschlüsse sind symmetrisch: Richtung von anderen Leistungen her entfernen, wenn abgewählt
        if (kind === "excludes" && !ids.includes(s.id)) {
          return { ...s, conditions: s.conditions.filter((c) => !(c.kind === "excludes" && c.targetId === service.id)) };
        }
        return s;
      })
    );
  };

  const filteredServices = services.filter((s) => {
    if (s.gender !== filter.gender) return false;
    if (filter.serviceTypeId && s.serviceTypeId !== filter.serviceTypeId) return false;
    return true;
  });

  const grouped: Record<string, ServiceRow[]> = {};
  [...filteredServices].sort((a, b) => a.serviceType.sortOrder - b.serviceType.sortOrder || a.sortOrder - b.sortOrder).forEach((s) => {
    const key = s.serviceType.name;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(s);
  });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <Loader2 className="w-8 h-8 animate-spin text-main-color" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 md:p-8">
      <div className="max-w-7xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
            <Link href={`/${slug}`} className="flex items-center gap-1 text-main-color hover:underline">
              <ArrowLeft size={18} />
              Zurück
            </Link>
            <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Services verwalten</h1>
            <span className="text-sm text-gray-500 dark:text-gray-400">({services.length} Services)</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/tenants/${slug}/services/csv`}
              download
              className="flex items-center gap-2 px-4 py-2 border-2 border-main-color text-main-color rounded-lg hover:bg-main-color/10"
            >
              <Download size={18} />
              CSV-Export
            </a>
            <button
              onClick={() => fileInput.current?.click()}
              disabled={importing}
              className="flex items-center gap-2 px-4 py-2 border-2 border-main-color text-main-color rounded-lg hover:bg-main-color/10 disabled:opacity-50"
            >
              {importing ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />}
              CSV-Import
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              aria-label="CSV-Datei für den Import"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) previewImport(file);
              }}
            />
            <button
              onClick={() => setShowVocabulary(!showVocabulary)}
              aria-expanded={showVocabulary}
              className="flex items-center gap-2 px-4 py-2 border-2 border-main-color text-main-color rounded-lg hover:bg-main-color/10"
            >
              <Languages size={18} />
              Begriffe & Auswahl
            </button>
            <button
              onClick={() => setShowTypeManager(!showTypeManager)}
              className="flex items-center gap-2 px-4 py-2 border-2 border-main-color text-main-color rounded-lg hover:bg-main-color/10"
            >
              <Settings size={18} />
              {vocab.terms.categories}
            </button>
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="flex items-center gap-2 px-4 py-2 bg-main-color text-white rounded-lg hover:bg-opacity-90"
            >
              <Plus size={18} />
              Neuer Service
            </button>
          </div>
        </div>

        {showVocabulary && (
          <VocabularySettings
            slug={slug}
            vocabulary={vocab}
            hasUnsaved={hasUnsaved}
            onSaved={async (v) => {
              applyVocabulary(v);
              await fetchAll();
            }}
          />
        )}

        {exampleCount > 0 && (
          <div role="note" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
            <AlertTriangle size={18} aria-hidden />
            <span className="flex-1 min-w-[16rem]">
              {exampleCount} Beispielpreis{exampleCount === 1 ? "" : "e"} aus der Branchenvorlage. Rechner und Angebote kennzeichnen sie als
              „Beispielpreis“, bis du sie änderst oder bestätigst.
            </span>
            <button
              onClick={() => {
                if (confirm(`Alle ${exampleCount} Beispielpreise unverändert als geprüfte Preise übernehmen?`)) {
                  confirmExamples(services.filter((s) => s.isExample).map((s) => s.id));
                }
              }}
              className="flex items-center gap-1 rounded-lg border border-amber-500 px-3 py-1.5 font-medium hover:bg-amber-100 dark:hover:bg-amber-900"
            >
              <CheckCircle2 size={16} aria-hidden />
              Alle als geprüft übernehmen
            </button>
          </div>
        )}

        {showTypeManager && (
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700">
            <h2 className="font-semibold text-lg mb-4 text-gray-800 dark:text-gray-100">{vocab.terms.categories} verwalten</h2>
            <div className="flex gap-3 mb-4">
              <input aria-label={`Name der ${vocab.terms.category}`}
                placeholder={`Name (${vocab.terms.category})`}
                value={newServiceTypeName}
                onChange={(e) => setNewServiceTypeName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addServiceType()}
                className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
              <button
                onClick={addServiceType}
                disabled={!newServiceTypeName || addingType}
                className="px-4 py-2 bg-main-color text-white rounded-lg hover:bg-opacity-90 disabled:opacity-50 flex items-center gap-2"
              >
                {addingType ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                Hinzufügen
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {serviceTypes.map((st) => (
                <div key={st.id} className="flex items-center justify-between px-4 py-2 bg-gray-50 dark:bg-gray-700 rounded-lg">
                  <span className="text-sm font-medium text-gray-800 dark:text-gray-100">{st.name}</span>
                  <button
                    onClick={() => deleteServiceType(st.id)}
                    className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="sticky top-0 z-20 -mx-4 md:-mx-8 px-4 md:px-8 py-3 mb-6 bg-gray-50/95 dark:bg-gray-900/95 backdrop-blur border-b border-gray-200 dark:border-gray-700 flex flex-wrap items-center gap-3">
          <button
            onClick={saveAll}
            disabled={!hasUnsaved || bulkSaving}
            className="flex items-center gap-2 px-4 py-2 bg-main-color text-white rounded-lg hover:bg-opacity-90 disabled:opacity-50"
          >
            {bulkSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
            Alle speichern{hasUnsaved ? ` (${dirtyRows.length})` : ""}
          </button>
          <span className="text-sm text-gray-600 dark:text-gray-300" aria-live="polite">
            {hasUnsaved
              ? `${dirtyRows.length} ungespeicherte Änderung${dirtyRows.length === 1 ? "" : "en"}`
              : "Alle Änderungen gespeichert"}
          </span>
          {warnings.length > 0 && (
            <span className="flex items-center gap-1 text-sm text-amber-700 dark:text-amber-400">
              <AlertTriangle size={16} aria-hidden />
              {warnings.length} Plausibilitätshinweis{warnings.length === 1 ? "" : "e"}
            </span>
          )}
          {bulkMessage && (
            <span role={bulkMessage.kind === "error" ? "alert" : "status"}
              className={`text-sm ${bulkMessage.kind === "error" ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}`}>
              {bulkMessage.text}
            </span>
          )}
        </div>

        {importPreview && (
          <ImportPreviewPanel
            preview={importPreview}
            busy={importing}
            onApply={applyImportFile}
            onCancel={() => { setImportPreview(null); setImportCsv(null); }}
          />
        )}

        <div className="flex gap-4 mb-6">
          {vocab.dimension && (
            <select aria-label={`${vocab.dimension.label} filtern`}
              value={filter.gender}
              onChange={(e) => setFilter({ ...filter, gender: e.target.value, serviceTypeId: "" })}
              className="px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg"
            >
              {dims.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          )}
          <select aria-label={`${vocab.terms.category} filtern`}
            value={filter.serviceTypeId}
            onChange={(e) => setFilter({ ...filter, serviceTypeId: e.target.value })}
            className="px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg"
          >
            <option value="">Alle {vocab.terms.categories}</option>
            {serviceTypes.map((st) => (
              <option key={st.id} value={st.id}>{st.name}</option>
            ))}
          </select>
        </div>

        {showAddForm && (
          <div className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700">
            <h2 className="font-semibold text-lg mb-4 text-gray-800 dark:text-gray-100">Neuen Service hinzufügen</h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {vocab.dimension && (
                <select aria-label={vocab.dimension.label}
                  value={newService.gender}
                  onChange={(e) => setNewService({ ...newService, gender: e.target.value })}
                  className="px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
                >
                  {dims.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              )}
              <select aria-label={vocab.terms.category}
                value={newService.serviceTypeId}
                onChange={(e) => setNewService({ ...newService, serviceTypeId: e.target.value })}
                className="px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              >
                <option value="">{vocab.terms.category} wählen *</option>
                {serviceTypes.map((st) => (
                  <option key={st.id} value={st.id}>{st.name}</option>
                ))}
              </select>
              <input aria-label="Name"
                placeholder="Name (z.B. Oberlippe)"
                value={newService.name}
                onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                className="px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
              <input aria-label={`Preis ${tierLabel(vocab.terms, vocab.tiers.tier5At)}`}
                type="number"
                placeholder={`Preis ${tierLabel(vocab.terms, vocab.tiers.tier5At)}`}
                value={newService.priceArea5}
                onChange={(e) => setNewService({ ...newService, priceArea5: e.target.value })}
                className="px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
              <input aria-label={`Preis ${tierLabel(vocab.terms, vocab.tiers.tier3At)}`}
                type="number"
                placeholder={`Preis ${tierLabel(vocab.terms, vocab.tiers.tier3At)}`}
                value={newService.priceArea3}
                onChange={(e) => setNewService({ ...newService, priceArea3: e.target.value })}
                className="px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
              />
              <input aria-label="Einzelpreis"
                type="number"
                placeholder="Einzelpreis *"
                value={newService.priceSingle}
                onChange={(e) => setNewService({ ...newService, priceSingle: e.target.value })}
                className="px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg"
                required
              />
              <button
                onClick={addService}
                disabled={!newService.name || !newService.serviceTypeId || !newService.priceSingle}
                className="px-4 py-2 bg-main-color text-white rounded-lg hover:bg-opacity-90 disabled:opacity-50"
              >
                Hinzufügen
              </button>
            </div>
          </div>
        )}

        {Object.entries(grouped).map(([serviceTypeName, items]) => (
          <div key={serviceTypeName} className="mb-8">
            <h2 className="text-xl font-bold text-main-color mb-4">{serviceTypeName}</h2>
            <div className="bg-white dark:bg-gray-800 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700">
              <table className="w-full">
                <thead>
                  <tr className="bg-gray-50 dark:bg-gray-700 text-left text-sm text-gray-600 dark:text-gray-300">
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3 text-center">{tierLabel(vocab.terms, vocab.tiers.tier5At)}</th>
                    <th className="px-4 py-3 text-center">{tierLabel(vocab.terms, vocab.tiers.tier3At)}</th>
                    <th className="px-4 py-3 text-center">Einzelpreis</th>
                    <th className="px-4 py-3 w-40"><span className="sr-only">Aktionen</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {items.map((service, index) => (
                    <Fragment key={service.id}>
                    <tr className={`hover:bg-gray-50 dark:hover:bg-gray-700/50 ${isDirty(service, saved[service.id]) ? "bg-amber-50/60 dark:bg-amber-900/10" : ""}`}>
                      <td className="px-4 py-3 text-gray-800 dark:text-gray-100">
                        {service.name}
                        {service.isPackage && (
                          <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-main-color/15 text-main-color text-xs font-semibold">
                            Paket · {service.itemIds.length} Leistung{service.itemIds.length === 1 ? "" : "en"}
                            {service.sessions > 1 ? ` · ${service.sessions} Sitzungen` : ""}
                          </span>
                        )}
                        {!service.isPackage && service.priceType !== "tiered" && (
                          <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-xs font-semibold">
                            {PRICE_TYPE_LABELS[service.priceType]}
                            {service.priceType === "quantity" && service.unit ? ` · je ${service.unit}` : ""}
                            {service.priceType === "surcharge" && service.surchargePercent ? ` · ${String(service.surchargePercent).replace(".", ",")} %` : ""}
                            {service.recurringInterval ? ` · ${INTERVAL_ADJECTIVE[service.recurringInterval]}` : ""}
                          </span>
                        )}
                        {service.priceFrom && (
                          <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-xs font-semibold">ab-Preis</span>
                        )}
                        {service.conditions.length > 0 && (
                          <span className="ml-2 inline-block px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-xs">
                            {service.conditions.length} Bedingung{service.conditions.length === 1 ? "" : "en"}
                          </span>
                        )}
                        {service.isExample && (
                          <span className="ml-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 text-xs font-semibold">
                            Beispielpreis
                            <button
                              type="button"
                              onClick={() => confirmExamples([service.id])}
                              className="underline"
                              aria-label={`${service.name}: Beispielpreis als geprüft übernehmen`}
                            >
                              bestätigen
                            </button>
                          </span>
                        )}
                        {warningsById.get(service.id)?.map((w) => (
                          <span key={w} className="flex items-start gap-1 text-xs text-amber-700 dark:text-amber-400 mt-1">
                            <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />
                            {w}
                          </span>
                        ))}
                        {saveError?.id === service.id && (
                          <span role="alert" className="block text-xs text-red-600 dark:text-red-400 mt-1">{saveError.message}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <input aria-label={`${service.name} – Preis ${tierLabel(vocab.terms, vocab.tiers.tier5At)}`}
                          type="number"
                          disabled={service.isPackage || service.priceType !== "tiered"}
                          title={service.isPackage || service.priceType !== "tiered" ? "Nur bei Preisart Staffel" : undefined}
                          value={service.priceArea5 ?? ""}
                          onChange={(e) => {
                            const val = e.target.value ? parseFloat(e.target.value) : null;
                            patchService(service.id, { priceArea5: val });
                          }}
                          className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded text-center text-sm"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input aria-label={`${service.name} – Preis ${tierLabel(vocab.terms, vocab.tiers.tier3At)}`}
                          type="number"
                          disabled={service.isPackage || service.priceType !== "tiered"}
                          title={service.isPackage || service.priceType !== "tiered" ? "Nur bei Preisart Staffel" : undefined}
                          value={service.priceArea3 ?? ""}
                          onChange={(e) => {
                            const val = e.target.value ? parseFloat(e.target.value) : null;
                            patchService(service.id, { priceArea3: val });
                          }}
                          className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded text-center text-sm"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <input aria-label={`${service.name} – ${service.priceType === "quantity" ? `Preis je ${service.unit ?? "Einheit"}` : service.priceType === "surcharge" ? "fester Zuschlag" : "Einzelpreis"}`}
                          type="number"
                          value={service.priceSingle}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            patchService(service.id, { priceSingle: val });
                          }}
                          className="w-20 px-2 py-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded text-center text-sm font-semibold"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex gap-1">
                          <button
                            onClick={() => move(service, -1)}
                            disabled={index === 0}
                            className="p-1.5 text-gray-500 hover:bg-main-color/10 rounded disabled:opacity-30"
                            title="Nach oben"
                            aria-label={`${service.name} nach oben verschieben`}
                          >
                            <ArrowUp size={16} />
                          </button>
                          <button
                            onClick={() => move(service, 1)}
                            disabled={index === items.length - 1}
                            className="p-1.5 text-gray-500 hover:bg-main-color/10 rounded disabled:opacity-30"
                            title="Nach unten"
                            aria-label={`${service.name} nach unten verschieben`}
                          >
                            <ArrowDown size={16} />
                          </button>
                          <button
                            onClick={() => setPackageEditorFor(packageEditorFor === service.id ? null : service.id)}
                            className={`p-1.5 rounded hover:bg-main-color/10 ${service.isPackage ? "text-main-color" : "text-gray-400"}`}
                            title="Preisart, Paket und Bedingungen"
                            aria-label={`${service.name}: Preisart, Paket und Bedingungen`}
                            aria-expanded={packageEditorFor === service.id}
                          >
                            <SlidersHorizontal size={16} />
                          </button>
                          <button
                            onClick={() => deleteService(service.id)}
                            className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                            title="Löschen"
                            aria-label={`${service.name} löschen`}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {packageEditorFor === service.id && (
                      <tr className="bg-main-color/5">
                        <td colSpan={5} className="px-4 py-4">
                          <DetailsEditor
                            service={service}
                            all={services}
                            onChange={(patch) => patchService(service.id, patch)}
                            onConditions={(kind, ids) => setConditions(service, kind, ids)}
                            onSave={() => updateService(service)}
                            saving={saving === service.id}
                            error={saveError?.id === service.id ? saveError.message : null}
                          />
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}

        {filteredServices.length === 0 && (
          <div className="text-center py-12 text-gray-500 dark:text-gray-400">
            Keine Leistungen gefunden. Lege zuerst eine {vocab.terms.category} an, dann eine neue Leistung.
          </div>
        )}
      </div>
    </div>
  );
}

const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));
const inputCls = "w-24 px-2 py-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 rounded";

/** Details einer Leistung: Preisart (inkl. Paket), Angaben je Preisart, Bedingungen. */
function DetailsEditor({
  service,
  all,
  onChange,
  onConditions,
  onSave,
  saving,
  error,
}: {
  service: ServiceRow;
  all: ServiceRow[];
  onChange: (patch: Partial<ServiceRow>) => void;
  onConditions: (kind: ConditionKind, ids: string[]) => void;
  onSave: () => void;
  saving: boolean;
  error: string | null;
}) {
  const sameDim = all.filter((c) => c.gender === service.gender && c.id !== service.id);
  const candidates = sameDim.filter((c) => !c.isPackage);
  const byType: Record<string, ServiceRow[]> = {};
  for (const c of candidates) (byType[c.serviceType.name] ??= []).push(c);
  const toggle = (id: string) =>
    onChange({ itemIds: service.itemIds.includes(id) ? service.itemIds.filter((x) => x !== id) : [...service.itemIds, id] });
  const kind: PriceType | "package" = service.isPackage ? "package" : service.priceType;
  const current = conditionsOf(service, all);
  const canRecur = !service.isPackage && (service.priceType === "fixed" || service.priceType === "quantity");

  return (
    <div className="space-y-4 text-sm text-gray-800 dark:text-gray-100">
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 font-medium">
          Preisart
          <select
            value={kind}
            onChange={(e) => {
              const v = e.target.value as PriceType | "package";
              if (v === "package") onChange({ isPackage: true, priceType: "tiered", recurringInterval: null });
              else onChange({
                isPackage: false,
                priceType: v,
                ...(v === "fixed" || v === "quantity" ? {} : { recurringInterval: null }),
                ...(v === "quantity" && !service.unit ? { unit: "Stück" } : {}),
              });
            }}
            className="px-2 py-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 rounded"
          >
            {(["tiered", "fixed", "quantity", "surcharge", "package"] as const).map((t) => (
              <option key={t} value={t}>{PRICE_TYPE_LABELS[t]}</option>
            ))}
          </select>
        </label>

        {kind === "quantity" && (
          <>
            <label className="flex flex-col gap-1">Einheit
              <input value={service.unit ?? ""} maxLength={20} placeholder="m², Std., Stück, km" onChange={(e) => onChange({ unit: e.target.value || null })} className={inputCls} />
            </label>
            <label className="flex flex-col gap-1">Menge min
              <input inputMode="decimal" value={service.quantityMin ?? ""} onChange={(e) => onChange({ quantityMin: num(e.target.value) })} className={inputCls} />
            </label>
            <label className="flex flex-col gap-1">Menge max
              <input inputMode="decimal" value={service.quantityMax ?? ""} onChange={(e) => onChange({ quantityMax: num(e.target.value) })} className={inputCls} />
            </label>
            <label className="flex flex-col gap-1">Schritt
              <input inputMode="decimal" value={service.quantityStep ?? ""} placeholder="1" onChange={(e) => onChange({ quantityStep: num(e.target.value) })} className={inputCls} />
            </label>
          </>
        )}
        {kind === "surcharge" && (
          <label className="flex flex-col gap-1">Zuschlag in %
            <input inputMode="decimal" value={service.surchargePercent ?? ""} placeholder="leer = fester Betrag" onChange={(e) => onChange({ surchargePercent: num(e.target.value) })} className="w-40 px-2 py-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 rounded" />
          </label>
        )}
        {kind !== "package" && (
          <label className="flex flex-col gap-1">Mindestpreis €
            <input inputMode="decimal" value={service.minPrice ?? ""} onChange={(e) => onChange({ minPrice: num(e.target.value) })} className={inputCls} />
          </label>
        )}
        {canRecur && (
          <label className="flex flex-col gap-1">Wiederkehrend
            <select
              value={service.recurringInterval ?? ""}
              onChange={(e) => onChange({ recurringInterval: (e.target.value || null) as Interval | null })}
              className="px-2 py-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 rounded"
            >
              <option value="">einmalig</option>
              {INTERVALS.map((i) => <option key={i} value={i}>{INTERVAL_ADJECTIVE[i]}</option>)}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 pb-1">
          <input type="checkbox" className="w-4 h-4 accent-main-color" checked={service.priceFrom} onChange={(e) => onChange({ priceFrom: e.target.checked })} />
          „ab“-Preis
        </label>
        {kind === "package" && (
          <label className="flex flex-col gap-1">Sitzungen je Leistung
            <input
              type="number"
              min={1}
              max={100}
              value={service.sessions}
              onChange={(e) => onChange({ sessions: Math.max(1, parseInt(e.target.value, 10) || 1) })}
              className="w-16 px-2 py-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 rounded text-center"
            />
          </label>
        )}
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400">
        {kind === "tiered" && "Zählt für die Staffel; Staffelpreise in der Tabelle."}
        {kind === "fixed" && "Fester Preis, zählt nicht für die Staffel."}
        {kind === "quantity" && "Preis in der Tabelle gilt je Einheit; Kundinnen und Kunden geben die Menge ein."}
        {kind === "surcharge" && "Prozent auf alle übrigen einmaligen Leistungen – oder, ohne Prozent, der Betrag aus der Tabelle."}
        {kind === "package" && "Festpreis, zählt nicht für die Staffel."}
      </p>

      {kind === "package" && (
        <fieldset>
          <legend className="font-medium mb-2">Enthaltene Leistungen{service.gender ? ` (${service.gender})` : ""}</legend>
          {candidates.length === 0 ? (
            <p className="text-gray-500 dark:text-gray-400">Keine Einzelleistungen vorhanden.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {Object.entries(byType).map(([typeName, list]) => (
                <div key={typeName}>
                  <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">{typeName}</p>
                  {list.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 py-0.5">
                      <input type="checkbox" className="w-4 h-4 accent-main-color" checked={service.itemIds.includes(c.id)} onChange={() => toggle(c.id)} />
                      {c.name}
                    </label>
                  ))}
                </div>
              ))}
            </div>
          )}
        </fieldset>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {CONDITION_KINDS.map((k) => (
          <fieldset key={k} className="border border-gray-200 dark:border-gray-700 rounded-lg p-2">
            <legend className="px-1 font-medium">{CONDITION_LABELS[k]}</legend>
            <div className="max-h-40 overflow-y-auto">
              {sameDim.length === 0 && <p className="text-gray-500">Keine weiteren Leistungen</p>}
              {sameDim.map((c) => (
                <label key={c.id} className="flex items-center gap-2 py-0.5">
                  <input
                    type="checkbox"
                    className="w-4 h-4 accent-main-color"
                    checked={current[k].includes(c.id)}
                    onChange={(e) => onConditions(k, e.target.checked ? [...current[k], c.id] : current[k].filter((x) => x !== c.id))}
                  />
                  <span>{c.name} <span className="text-xs text-gray-500">({c.serviceType.name})</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>

      {error && <p role="alert" className="text-red-600 dark:text-red-400">{error}</p>}
      <button
        type="button"
        onClick={onSave}
        disabled={saving || (service.isPackage && service.itemIds.length === 0)}
        className="px-4 py-2 bg-main-color text-white rounded-lg hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
        Details speichern
      </button>
    </div>
  );
}

/** Vorschau eines CSV-Imports: Änderungen, neue Einträge, Fehler und Plausibilitätshinweise. */
function ImportPreviewPanel({
  preview,
  busy,
  onApply,
  onCancel,
}: {
  preview: ImportPreview;
  busy: boolean;
  onApply: () => void;
  onCancel: () => void;
}) {
  const nothing = preview.updates.length === 0 && preview.creates.length === 0;
  const lineOf = (serviceId: string) => (serviceId.startsWith("neu-") ? `Zeile ${serviceId.slice(4)} (neu)` : null);
  const updateLine = new Map(preview.updates.map((u) => [u.id, u]));
  return (
    <section aria-label="Vorschau CSV-Import" className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border-2 border-main-color/40 text-sm text-gray-800 dark:text-gray-100 space-y-4">
      <h2 className="font-semibold text-lg">Vorschau CSV-Import</h2>
      <p>
        {preview.updates.length} geändert · {preview.creates.length} neu · {preview.unchanged} unverändert
        {preview.errors.length > 0 && <> · <strong className="text-red-600 dark:text-red-400">{preview.errors.length} Fehler</strong></>}
        . Gelöscht wird beim Import nichts.
      </p>

      {preview.errors.length > 0 && (
        <div role="alert">
          <h3 className="font-semibold text-red-600 dark:text-red-400 mb-1">Fehler – Import erst nach Korrektur der Datei möglich</h3>
          <ul className="list-disc pl-5 space-y-0.5">
            {preview.errors.map((e) => <li key={`${e.line}-${e.message}`}>Zeile {e.line}: {e.message}</li>)}
          </ul>
        </div>
      )}

      {preview.updates.length > 0 && (
        <div>
          <h3 className="font-semibold mb-1">Änderungen</h3>
          <ul className="space-y-0.5 max-h-60 overflow-y-auto">
            {preview.updates.map((u) => (
              <li key={u.id}>
                Zeile {u.line}, <strong>{u.name}</strong>:{" "}
                {u.changes.map((c) => `${FIELD_LABEL[c.field] ?? c.field} ${showValue(c.field, c.from)} → ${showValue(c.field, c.to)}`).join(", ")}
              </li>
            ))}
          </ul>
        </div>
      )}

      {preview.creates.length > 0 && (
        <div>
          <h3 className="font-semibold mb-1">Neue Leistungen</h3>
          <ul className="space-y-0.5 max-h-60 overflow-y-auto">
            {preview.creates.map((c) => (
              <li key={c.line}>Zeile {c.line}: {c.gender} · {c.serviceTypeName} · <strong>{c.name}</strong> · {formatEuro(c.priceSingle)}</li>
            ))}
          </ul>
        </div>
      )}

      {preview.warnings.length > 0 && (
        <div>
          <h3 className="font-semibold text-amber-700 dark:text-amber-400 mb-1">Plausibilitätshinweise nach dem Import ({preview.warnings.length})</h3>
          <ul className="list-disc pl-5 space-y-0.5 max-h-60 overflow-y-auto">
            {preview.warnings.map((w) => (
              <li key={`${w.serviceId}-${w.message}`}>
                {lineOf(w.serviceId) ?? (updateLine.has(w.serviceId) ? `Zeile ${updateLine.get(w.serviceId)!.line}` : "Bestand")}: {w.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex gap-2">
        <button
          onClick={onApply}
          disabled={busy || preview.errors.length > 0 || nothing}
          className="flex items-center gap-2 px-4 py-2 bg-main-color text-white rounded-lg hover:bg-opacity-90 disabled:opacity-50"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
          Import übernehmen
        </button>
        <button onClick={onCancel} className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg">
          Abbrechen
        </button>
      </div>
    </section>
  );
}
