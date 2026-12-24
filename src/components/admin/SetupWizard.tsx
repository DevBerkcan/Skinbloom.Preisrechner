"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCircle2, Circle, ExternalLink, Loader2, Upload } from "lucide-react";
import { LogoUpload } from "@/components/LogoUpload";
import { whiteTextContrast } from "@/lib/color";

interface Check {
  key: string;
  ok: boolean;
  required: boolean;
  text: string;
}
interface Branding {
  logoUrl: string | null;
  mainColor: string;
  secondaryColor: string;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
}
interface SetupState {
  completed: boolean;
  industry: string;
  canChangeIndustry: boolean;
  branding: Branding;
  publicEnabled: boolean;
  checks: Check[];
  canPublish: boolean;
}
interface ImportPreview {
  updates: unknown[];
  creates: unknown[];
  unchanged: number;
  errors: { line: number; message: string }[];
}

const STEPS = ["Branche", "Logo", "Farben & Kontakt", "Preise", "Vorschau", "Veröffentlichen"] as const;
const box = "rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-3";
const input = "rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2";
const primary = "flex items-center gap-2 rounded-lg bg-main-color px-4 py-2 font-semibold text-white disabled:opacity-60";
const secondary = "flex items-center gap-2 rounded-lg border border-main-color px-4 py-2 font-semibold text-main-color disabled:opacity-60";

export default function SetupWizard({ slug, industries }: { slug: string; industries: { id: string; label: string; description: string }[] }) {
  const [state, setState] = useState<SetupState | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [industry, setIndustry] = useState("");
  const [examples, setExamples] = useState(true);
  const [branding, setBranding] = useState<Branding | null>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);

  const load = async () => {
    const res = await fetch(`/api/tenants/${slug}/setup`);
    const body = await res.json();
    if (!res.ok) return setMessage({ ok: false, text: body.error || "Laden fehlgeschlagen" });
    setState(body);
    setIndustry((i) => i || body.industry);
    setBranding((b) => b ?? body.branding);
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const request = async (url: string, method: string, json: unknown) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(json) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ ok: false, text: body.error || "Aktion fehlgeschlagen" });
        return null;
      }
      return body;
    } finally {
      setBusy(false);
    }
  };

  const saveBranding = async (fields: Partial<Branding>, next: boolean) => {
    const body = await request(`/api/tenants/${slug}/branding`, "PUT", fields);
    if (!body) return;
    setBranding((b) => ({ ...b!, ...body }));
    await load();
    setMessage({ ok: true, text: "Gespeichert." });
    if (next) setStep((s) => s + 1);
  };

  if (!state || !branding) {
    return (
      <main className="p-6">
        {message ? <p role="alert">{message.text}</p> : <Loader2 className="animate-spin" aria-label="Lädt" />}
      </main>
    );
  }

  const contrast = whiteTextContrast(branding.mainColor);
  const examplesLeft = state.checks.find((c) => c.key === "examples");

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-950 p-4 md:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link href={`/${slug}`} className="flex items-center gap-1 text-main-color hover:underline">
            <ArrowLeft size={18} aria-hidden /> Rechner
          </Link>
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Einrichtung</h1>
          {state.completed && <span className="rounded-full bg-green-100 dark:bg-green-900 px-2 py-0.5 text-xs text-green-800 dark:text-green-200">abgeschlossen</span>}
        </div>

        <nav aria-label="Schritte">
          <ol className="flex flex-wrap gap-2">
            {STEPS.map((label, i) => (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => setStep(i)}
                  aria-current={i === step ? "step" : undefined}
                  className={`rounded-full px-3 py-1 text-sm border ${i === step ? "bg-main-color text-white border-main-color" : "border-gray-300 dark:border-gray-600"}`}
                >
                  {i + 1}. {label}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div aria-live="polite">
          {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-300"}>{message.text}</p>}
        </div>

        {step === 0 && (
          <section className={box} aria-labelledby="st-industry">
            <h2 id="st-industry" className="text-lg font-semibold">Branche</h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">Die Branche legt Begriffe, Auswahl (z. B. Fahrzeugklasse) und Beispiel-Leistungen fest.</p>
            <fieldset disabled={!state.canChangeIndustry || busy} className="space-y-2">
              <legend className="sr-only">Branche wählen</legend>
              {industries.map((t) => (
                <label key={t.id} className="flex items-start gap-2 rounded-lg border border-gray-200 dark:border-gray-700 p-2">
                  <input type="radio" name="industry" value={t.id} checked={industry === t.id} onChange={() => setIndustry(t.id)} className="mt-1 h-4 w-4 accent-main-color" />
                  <span>
                    <span className="font-medium">{t.label}</span>
                    {t.id === state.industry && <span className="ml-2 text-xs text-gray-500">(aktuell)</span>}
                    <span className="block text-sm text-gray-600 dark:text-gray-400">{t.description}</span>
                  </span>
                </label>
              ))}
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={examples} onChange={(e) => setExamples(e.target.checked)} className="h-4 w-4 accent-main-color" />
                Beispiel-Leistungen anlegen (Preise als „Beispielpreis“ markiert)
              </label>
            </fieldset>
            {state.canChangeIndustry ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className={secondary}
                  onClick={async () => {
                    if (!confirm("Begriffe und alle bisherigen (Beispiel-)Leistungen werden ersetzt. Fortfahren?")) return;
                    const body = await request(`/api/tenants/${slug}/setup`, "POST", { action: "industry", industry, exampleServices: examples });
                    if (body) {
                      setState(body.state);
                      setMessage({ ok: true, text: `Branche übernommen – ${body.services} Leistungen angelegt.` });
                    }
                  }}
                >
                  Branche übernehmen
                </button>
                <button type="button" className={primary} onClick={() => setStep(1)}>
                  Weiter <ArrowRight size={16} aria-hidden />
                </button>
              </div>
            ) : (
              <>
                <p className="text-sm text-amber-800 dark:text-amber-200">
                  Die Branche lässt sich nicht mehr wechseln, weil es schon eigene Leistungen, Kunden, Angebote oder Anfragen gibt.
                  Begriffe lassen sich unter <Link href={`/${slug}/admin/services`} className="underline">Leistungen → Begriffe &amp; Auswahl</Link> anpassen.
                </p>
                <button type="button" className={primary} onClick={() => setStep(1)}>
                  Weiter <ArrowRight size={16} aria-hidden />
                </button>
              </>
            )}
          </section>
        )}

        {step === 1 && (
          <section className={box} aria-labelledby="st-logo">
            <h2 id="st-logo" className="text-lg font-semibold">Logo</h2>
            <LogoUpload value={branding.logoUrl} onChange={(logoUrl) => setBranding({ ...branding, logoUrl })} />
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} className={primary} onClick={() => saveBranding({ logoUrl: branding.logoUrl }, true)}>
                Speichern und weiter <ArrowRight size={16} aria-hidden />
              </button>
              <button type="button" className={secondary} onClick={() => setStep(2)}>
                Überspringen
              </button>
            </div>
          </section>
        )}

        {step === 2 && (
          <section className={box} aria-labelledby="st-colors">
            <h2 id="st-colors" className="text-lg font-semibold">Farben &amp; Kontakt</h2>
            <div className="flex flex-wrap gap-4">
              {(["mainColor", "secondaryColor"] as const).map((key) => (
                <label key={key} className="flex items-center gap-2">
                  <input type="color" value={branding[key]} onChange={(e) => setBranding({ ...branding, [key]: e.target.value })} className="h-10 w-14 rounded border border-gray-300" />
                  <span>{key === "mainColor" ? "Hauptfarbe" : "Zweitfarbe"}</span>
                  <code className="text-xs">{branding[key]}</code>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-lg px-4 py-2 font-semibold text-white" style={{ backgroundColor: branding.mainColor }}>
                Beispiel-Knopf
              </span>
              <span className="rounded-lg px-4 py-2 font-semibold text-white" style={{ backgroundColor: branding.secondaryColor }}>
                Zweitfarbe
              </span>
              {contrast !== null && contrast < 3 && (
                <span role="note" className="text-sm text-amber-800 dark:text-amber-200">
                  Weiße Schrift ist auf der Hauptfarbe schwer lesbar (Kontrast {contrast.toFixed(1)}:1, empfohlen ≥ 3:1).
                </span>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label>
                <span className="block text-sm font-medium">Kontakt-E-Mail</span>
                <input type="email" value={branding.contactEmail ?? ""} onChange={(e) => setBranding({ ...branding, contactEmail: e.target.value })} className={`${input} w-full`} />
              </label>
              <label>
                <span className="block text-sm font-medium">Telefon</span>
                <input value={branding.contactPhone ?? ""} onChange={(e) => setBranding({ ...branding, contactPhone: e.target.value })} className={`${input} w-full`} />
              </label>
              <label>
                <span className="block text-sm font-medium">Website</span>
                <input value={branding.website ?? ""} placeholder="https://" onChange={(e) => setBranding({ ...branding, website: e.target.value })} className={`${input} w-full`} />
              </label>
            </div>
            <button
              type="button"
              disabled={busy}
              className={primary}
              onClick={() =>
                saveBranding(
                  {
                    mainColor: branding.mainColor,
                    secondaryColor: branding.secondaryColor,
                    contactEmail: branding.contactEmail ?? "",
                    contactPhone: branding.contactPhone ?? "",
                    website: branding.website ?? "",
                  },
                  true
                )
              }
            >
              Speichern und weiter <ArrowRight size={16} aria-hidden />
            </button>
          </section>
        )}

        {step === 3 && (
          <section className={box} aria-labelledby="st-prices">
            <h2 id="st-prices" className="text-lg font-semibold">Preise</h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Preise direkt unter <Link href={`/${slug}/admin/services`} className="underline">Leistungen</Link> bearbeiten oder eine Preisliste als CSV importieren
              (Vorlage: dort „CSV-Export“). Beispielpreise bitte prüfen und bestätigen.
            </p>
            {examplesLeft && <p className={examplesLeft.ok ? "text-sm text-green-700 dark:text-green-300" : "text-sm text-amber-800 dark:text-amber-200"}>{examplesLeft.text}</p>}
            <label className={`${secondary} w-fit cursor-pointer`}>
              <Upload size={16} aria-hidden /> CSV wählen
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  const text = await file.text();
                  const body = await request(`/api/tenants/${slug}/services/csv`, "POST", { csv: text });
                  if (body) {
                    setCsv(text);
                    setPreview(body);
                  }
                }}
              />
            </label>
            {preview && (
              <div data-testid="import-preview" className="rounded-lg bg-gray-50 dark:bg-gray-800 p-3 text-sm space-y-2">
                <p>
                  Vorschau: {preview.updates.length} geändert, {preview.creates.length} neu, {preview.unchanged} unverändert, {preview.errors.length} Fehler.
                </p>
                {preview.errors.length > 0 && (
                  <ul className="list-disc pl-5 text-red-700 dark:text-red-300">
                    {preview.errors.slice(0, 10).map((e, i) => (
                      <li key={i}>
                        Zeile {e.line}: {e.message}
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  disabled={busy || preview.errors.length > 0}
                  className={primary}
                  onClick={async () => {
                    const body = await request(`/api/tenants/${slug}/services/csv`, "POST", { csv, apply: true });
                    if (body) {
                      setPreview(null);
                      setCsv(null);
                      setMessage({ ok: true, text: `Import übernommen: ${body.updates.length} geändert, ${body.creates.length} neu.` });
                      await load();
                    }
                  }}
                >
                  Import übernehmen
                </button>
              </div>
            )}
            <button type="button" className={primary} onClick={() => setStep(4)}>
              Weiter <ArrowRight size={16} aria-hidden />
            </button>
          </section>
        )}

        {step === 4 && (
          <section className={box} aria-labelledby="st-preview">
            <h2 id="st-preview" className="text-lg font-semibold">Vorschau</h2>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Der Beratungsrechner zeigt dieselben Leistungen und Preise wie der öffentliche Rechner – dort aber ohne Rabatte.
            </p>
            <div className="flex flex-wrap gap-2">
              <a href={`/${slug}`} target="_blank" rel="noopener" className={secondary}>
                Beratungsrechner öffnen <ExternalLink size={16} aria-hidden />
              </a>
              {state.publicEnabled && (
                <a href={`/p/${slug}`} target="_blank" rel="noopener" className={secondary}>
                  Öffentlichen Rechner öffnen <ExternalLink size={16} aria-hidden />
                </a>
              )}
              <button type="button" className={primary} onClick={() => setStep(5)}>
                Weiter <ArrowRight size={16} aria-hidden />
              </button>
            </div>
          </section>
        )}

        {step === 5 && (
          <section className={box} aria-labelledby="st-publish">
            <h2 id="st-publish" className="text-lg font-semibold">Veröffentlichen</h2>
            <ul className="space-y-1" data-testid="publish-checks">
              {state.checks.map((c) => (
                <li key={c.key} className="flex items-center gap-2 text-sm">
                  {c.ok ? <CheckCircle2 size={16} className="text-green-600" aria-label="erfüllt" /> : <Circle size={16} className={c.required ? "text-red-600" : "text-gray-400"} aria-label="offen" />}
                  <span>
                    {c.text}
                    {!c.required && " (optional)"}
                  </span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || !state.canPublish}
                className={primary}
                onClick={async () => {
                  const body = await request(`/api/tenants/${slug}/setup`, "POST", { action: "complete", publish: true });
                  if (body) {
                    setState(body);
                    setMessage({ ok: true, text: "Veröffentlicht: Der öffentliche Rechner ist jetzt erreichbar." });
                  }
                }}
              >
                Öffentlichen Rechner veröffentlichen
              </button>
              <button
                type="button"
                disabled={busy}
                className={secondary}
                onClick={async () => {
                  const body = await request(`/api/tenants/${slug}/setup`, "POST", { action: "complete", publish: false });
                  if (body) {
                    setState(body);
                    setMessage({ ok: true, text: "Einrichtung abgeschlossen (ohne öffentlichen Rechner)." });
                  }
                }}
              >
                Nur intern nutzen
              </button>
            </div>
            {state.publicEnabled && (
              <p className="text-sm">
                Adresse: <a className="underline text-main-color" href={`/p/${slug}`}>/p/{slug}</a> · Einbettung unter{" "}
                <Link className="underline" href={`/${slug}/admin/online`}>Online-Rechner</Link>
              </p>
            )}
          </section>
        )}
      </div>
    </main>
  );
}
