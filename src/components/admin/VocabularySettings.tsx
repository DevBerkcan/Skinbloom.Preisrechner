"use client";
import { useEffect, useState } from "react";
import { Loader2, Plus, Save, Trash2 } from "lucide-react";
import {
  MAX_DIMENSION_OPTIONS,
  MAX_OPTION_LENGTH,
  MAX_TERM_LENGTH,
  NO_DIMENSION,
  TERM_KEYS,
  TERM_LABELS,
  type Terms,
  type Vocabulary,
} from "@/lib/terms";

interface OptionRow {
  /** bisheriger Wert (null = neu) */
  orig: string | null;
  value: string;
}

const field = "px-2 py-1 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded";

/**
 * Begriffe, Auswahl-Dimension (z. B. Geschlecht, Fahrzeugklasse) und Staffelgrenzen eines Mandanten.
 * Umbenannte Werte werden in Leistungen, Kunden und Anfragen nachgezogen; entfernte Werte mit
 * Leistungen müssen einem neuen Wert zugeordnet werden.
 */
export function VocabularySettings({
  slug,
  vocabulary,
  hasUnsaved,
  onSaved,
}: {
  slug: string;
  vocabulary: Vocabulary;
  hasUnsaved: boolean;
  onSaved: (v: Vocabulary) => void | Promise<void>;
}) {
  const [terms, setTerms] = useState<Terms>(vocabulary.terms);
  const [hasDimension, setHasDimension] = useState(vocabulary.dimension !== null);
  const [label, setLabel] = useState(vocabulary.dimension?.label ?? "");
  const [rows, setRows] = useState<OptionRow[]>(
    (vocabulary.dimension?.options ?? []).map((o) => ({ orig: o, value: o }))
  );
  const [tier3, setTier3] = useState(String(vocabulary.tiers.tier3At));
  const [tier5, setTier5] = useState(String(vocabulary.tiers.tier5At));
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    fetch(`/api/tenants/${slug}/vocabulary`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setUsage(d.usage ?? {}));
  }, [slug, vocabulary]);

  const newValues = hasDimension ? rows.map((r) => r.value.trim()).filter(Boolean) : [NO_DIMENSION];
  const kept = new Set(rows.filter((r) => r.orig !== null).map((r) => r.orig));
  /** bisherige Werte, die wegfallen und noch Leistungen haben */
  const orphans = Object.keys(usage).filter((v) => usage[v] > 0 && (hasDimension ? !kept.has(v) : v !== NO_DIMENSION));

  const renames = (): Record<string, string> => {
    const out: Record<string, string> = {};
    if (hasDimension) for (const r of rows) if (r.orig !== null && r.orig !== r.value.trim()) out[r.orig] = r.value.trim();
    for (const v of orphans) out[v] = targets[v] ?? newValues[0] ?? NO_DIMENSION;
    return out;
  };

  const save = async () => {
    if (hasUnsaved) {
      setMessage({ kind: "error", text: "Bitte zuerst die ungespeicherten Preisänderungen speichern." });
      return;
    }
    setBusy(true);
    setMessage(null);
    const res = await fetch(`/api/tenants/${slug}/vocabulary`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        terms,
        dimension: hasDimension ? { label, options: rows.map((r) => r.value) } : null,
        tiers: { tier3At: Number(tier3), tier5At: Number(tier5) },
        renames: renames(),
      }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setMessage({ kind: "error", text: data.error || "Speichern fehlgeschlagen" });
      return;
    }
    const v = data.vocabulary as Vocabulary;
    setRows((v.dimension?.options ?? []).map((o) => ({ orig: o, value: o })));
    setTargets({});
    setMessage({ kind: "ok", text: "Begriffe gespeichert." });
    await onSaved(v);
  };

  return (
    <section
      aria-labelledby="vocab-heading"
      className="bg-white dark:bg-gray-800 rounded-xl p-6 mb-6 border border-gray-200 dark:border-gray-700 text-sm text-gray-800 dark:text-gray-100 space-y-6"
    >
      <h2 id="vocab-heading" className="font-semibold text-lg">Begriffe & Auswahl</h2>

      <fieldset>
        <legend className="font-medium mb-2">Begriffe im Rechner, im Angebot und in E-Mails</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {TERM_KEYS.map((k) => (
            <label key={k} className="flex flex-col gap-1">
              {TERM_LABELS[k]}
              <input
                value={terms[k]}
                maxLength={MAX_TERM_LENGTH}
                onChange={(e) => setTerms({ ...terms, [k]: e.target.value })}
                className={field}
              />
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="font-medium mb-2">Auswahl vor den Leistungen</legend>
        <label className="flex items-center gap-2 mb-3">
          <input
            type="checkbox"
            className="w-4 h-4 accent-main-color"
            checked={hasDimension}
            onChange={(e) => {
              setHasDimension(e.target.checked);
              if (e.target.checked && rows.length === 0) setRows([{ orig: null, value: "" }, { orig: null, value: "" }]);
            }}
          />
          Kundinnen und Kunden wählen zuerst eine Variante (z. B. Geschlecht, Fahrzeugklasse, Objektart)
        </label>
        {hasDimension && (
          <div className="space-y-2">
            <label className="flex flex-col gap-1 max-w-xs">
              Bezeichnung
              <input value={label} maxLength={MAX_OPTION_LENGTH} onChange={(e) => setLabel(e.target.value)} className={field} />
            </label>
            <ul className="space-y-2">
              {rows.map((r, i) => (
                <li key={i} className="flex items-center gap-2">
                  <input
                    aria-label={`Wert ${i + 1}`}
                    value={r.value}
                    maxLength={MAX_OPTION_LENGTH}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                    className={field}
                  />
                  {r.orig !== null && (usage[r.orig] ?? 0) > 0 && (
                    <span className="text-xs text-gray-500">{usage[r.orig]} Leistungen</span>
                  )}
                  {r.orig !== null && r.orig !== r.value.trim() && r.value.trim() !== "" && (
                    <span className="text-xs text-gray-500">wird umbenannt (vorher „{r.orig}“)</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setRows(rows.filter((_, j) => j !== i))}
                    aria-label={`Wert ${r.value || i + 1} entfernen`}
                    className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded"
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setRows([...rows, { orig: null, value: "" }])}
              disabled={rows.length >= MAX_DIMENSION_OPTIONS}
              className="flex items-center gap-1 text-main-color disabled:opacity-50"
            >
              <Plus size={14} /> Wert hinzufügen
            </button>
          </div>
        )}
        {orphans.length > 0 && newValues.length > 0 && (
          <div className="mt-3 space-y-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950 dark:border-amber-700 p-3">
            <p>Diese Werte fallen weg. Ihre Leistungen, Kunden und Anfragen werden umgehängt:</p>
            {orphans.map((v) => (
              <label key={v || "none"} className="flex items-center gap-2">
                {v === NO_DIMENSION ? "Ohne Auswahl" : `„${v}“`} ({usage[v]} Leistungen) →
                <select
                  value={targets[v] ?? newValues[0]}
                  onChange={(e) => setTargets({ ...targets, [v]: e.target.value })}
                  className={field}
                >
                  {newValues.map((n) => (
                    <option key={n || "none"} value={n}>{n === NO_DIMENSION ? "ohne Auswahl" : n}</option>
                  ))}
                </select>
              </label>
            ))}
            <p className="text-xs">Gespeicherte Angebote bleiben unverändert. Bei gleichen Namen entstehen doppelte Leistungen – bitte danach prüfen.</p>
          </div>
        )}
      </fieldset>

      <fieldset>
        <legend className="font-medium mb-2">Staffel (gilt für Leistungen mit Preisart „Staffel“)</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex flex-col gap-1">
            Erste Stufe ab
            <input type="number" min={2} max={99} value={tier3} onChange={(e) => setTier3(e.target.value)} className={`${field} w-24`} />
          </label>
          <label className="flex flex-col gap-1">
            Zweite Stufe ab
            <input type="number" min={3} max={100} value={tier5} onChange={(e) => setTier5(e.target.value)} className={`${field} w-24`} />
          </label>
        </div>
        <p className="mt-1 text-xs text-gray-500">Gezählt werden die gewählten {terms.tierUnits || "Einheiten"}.</p>
      </fieldset>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="flex items-center gap-2 px-4 py-2 bg-main-color text-white rounded-lg hover:opacity-90 disabled:opacity-50"
        >
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
          Begriffe speichern
        </button>
        {message && (
          <span role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-red-600 dark:text-red-400" : "text-green-700 dark:text-green-400"}>
            {message.text}
          </span>
        )}
      </div>
    </section>
  );
}
