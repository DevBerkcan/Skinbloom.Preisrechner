"use client";

import { useEffect, useState } from "react";
import { CreditCard, Loader2, Save } from "lucide-react";
import {
  LIMITS,
  activeFinancing,
  financingOffer,
  financingProblems,
  formatCents,
  impliedEffectiveRateBp,
  monthlyRateCents,
  parseDecimalToHundredths,
} from "@/lib/financing";

interface Form {
  enabled: boolean;
  provider: string;
  url: string;
  minAmount: string;
  terms: string;
  nominalRate: string;
  effectiveRate: string;
  legalText: string;
}

interface ApiValue {
  enabled: boolean;
  provider: string | null;
  url: string | null;
  minAmountCents: number | null;
  termsMonths: number[];
  nominalRateBp: number | null;
  effectiveRateBp: number | null;
  legalText: string | null;
}

const hundredthsToInput = (v: number | null) =>
  v === null ? "" : (v / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });

const toForm = (v: ApiValue): Form => ({
  enabled: v.enabled,
  provider: v.provider ?? "",
  url: v.url ?? "",
  minAmount: hundredthsToInput(v.minAmountCents),
  terms: v.termsMonths.join(", "),
  nominalRate: hundredthsToInput(v.nominalRateBp),
  effectiveRate: hundredthsToInput(v.effectiveRateBp),
  legalText: v.legalText ?? "",
});

const toApi = (f: Form): ApiValue => ({
  enabled: f.enabled,
  provider: f.provider.trim() || null,
  url: f.url.trim() || null,
  minAmountCents: parseDecimalToHundredths(f.minAmount),
  termsMonths: f.terms
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((t) => Number(t))
    .filter((t) => Number.isInteger(t)),
  nominalRateBp: parseDecimalToHundredths(f.nominalRate),
  effectiveRateBp: parseDecimalToHundredths(f.effectiveRate),
  legalText: f.legalText.trim() || null,
});

const input =
  "w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100";

/** Finanzierung eines Mandanten pflegen (nur Superadmin). */
export function FinancingSettings({ slug }: { slug: string }) {
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    // Verspätete Antworten (z. B. doppelter Effekt) dürfen Eingaben nicht überschreiben
    let cancelled = false;
    fetch(`/api/tenants/${encodeURIComponent(slug)}/financing`)
      .then((r) => (r.ok ? r.json() : null))
      .then((v: ApiValue | null) => {
        if (v && !cancelled) setForm((current) => current ?? toForm(v));
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (!form) return <Loader2 className="animate-spin text-main-color" size={20} />;

  const set = (patch: Partial<Form>) => {
    setForm({ ...form, ...patch });
    setMessage(null);
  };
  const value = toApi(form);
  const problems = financingProblems(value);
  const preview = activeFinancing({ ...value, enabled: true });
  const example = preview ? financingOffer(Math.max(1000, preview.minAmountCents / 100), preview) : null;
  const implied = value.nominalRateBp !== null ? impliedEffectiveRateBp(value.nominalRateBp) : null;

  const save = async () => {
    setSaving(true);
    setMessage(null);
    const res = await fetch(`/api/tenants/${encodeURIComponent(slug)}/financing`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setForm(toForm(data));
      setMessage({ ok: true, text: data.enabled ? "Gespeichert – Finanzierung ist aktiv." : "Gespeichert – Finanzierung ist aus." });
    } else {
      setMessage({ ok: false, text: [data.error, ...(data.problems ?? [])].filter(Boolean).join(" · ") || "Fehler beim Speichern" });
    }
    setSaving(false);
  };

  return (
    <div className="space-y-4 text-sm text-gray-800 dark:text-gray-100" data-testid="financing-settings">
      <label className="flex items-center gap-2 font-medium">
        <input
          type="checkbox"
          className="w-4 h-4 accent-main-color"
          checked={form.enabled}
          onChange={(e) => set({ enabled: e.target.checked })}
        />
        Finanzierung im Rechner und im PDF anzeigen
      </label>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="block">
          <span className="block mb-1">Anbieter</span>
          <input className={input} value={form.provider} maxLength={LIMITS.providerMax} onChange={(e) => set({ provider: e.target.value })} />
        </label>
        <label className="block">
          <span className="block mb-1">Link zum Antrag (https://…)</span>
          <input className={input} type="url" value={form.url} onChange={(e) => set({ url: e.target.value })} />
        </label>
        <label className="block">
          <span className="block mb-1">Mindestbetrag (€)</span>
          <input className={input} inputMode="decimal" value={form.minAmount} onChange={(e) => set({ minAmount: e.target.value })} />
        </label>
        <label className="block">
          <span className="block mb-1">Laufzeiten in Monaten (z. B. 6, 12, 24)</span>
          <input className={input} value={form.terms} onChange={(e) => set({ terms: e.target.value })} />
        </label>
        <label className="block">
          <span className="block mb-1">Gebundener Sollzins p. a. (%)</span>
          <input className={input} inputMode="decimal" value={form.nominalRate} onChange={(e) => set({ nominalRate: e.target.value })} />
        </label>
        <label className="block">
          <span className="block mb-1">Effektiver Jahreszins (%)</span>
          <input className={input} inputMode="decimal" value={form.effectiveRate} onChange={(e) => set({ effectiveRate: e.target.value })} />
          {implied !== null && (
            <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
              Aus dem Sollzins ergeben sich mindestens {hundredthsToInput(implied)} %.
            </span>
          )}
        </label>
      </div>

      <label className="block">
        <span className="block mb-1">Pflichttext (nach anwaltlicher Prüfung)</span>
        <textarea
          className={input}
          rows={4}
          maxLength={LIMITS.legalTextMax}
          value={form.legalText}
          onChange={(e) => set({ legalText: e.target.value })}
        />
      </label>

      {problems.length > 0 ? (
        <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-300" role="status">
          <p className="font-medium">Unvollständig – im Rechner werden keine Raten angezeigt:</p>
          <ul className="list-disc ml-5">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : (
        example?.kind === "examples" &&
        preview && (
          <div className="p-3 rounded-lg bg-gray-50 dark:bg-gray-800">
            <p className="font-medium flex items-center gap-2">
              <CreditCard size={16} /> Vorschau für {formatCents(example.amountCents)}
            </p>
            {preview.termsMonths.map((m) => (
              <p key={m}>
                {m} Monate: {formatCents(monthlyRateCents(example.amountCents, m, preview.nominalRateBp))} / Monat
              </p>
            ))}
          </div>
        )
      )}

      {message && (
        <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}>
          {message.text}
        </p>
      )}

      <button
        type="button"
        onClick={save}
        disabled={saving || (form.enabled && problems.length > 0)}
        className="px-4 py-2 bg-main-color text-white rounded-lg hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
      >
        {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
        Finanzierung speichern
      </button>
    </div>
  );
}
