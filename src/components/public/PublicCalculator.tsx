"use client";

import Link from "next/link";
/**
 * Öffentlicher Rechner (/p/[slug] und Widget /embed/[slug]).
 * Bekommt nur öffentliche Daten (PublicTenant, PublicCatalog). Preise rechnet der Server;
 * kein Rabatt, keine Admin-Elemente. Bedienbar per Tastatur (native Formularelemente).
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { TenantLogo } from "@/components/TenantLogo";
import type { PublicCatalog, PublicItem, PublicQuoteView, PublicTenant } from "@/lib/publicCalc";
import { indexConditions, isVisible, sanitizeSelection, toggleSelection } from "@/lib/conditions";
import { INTERVAL_ADJECTIVE, INTERVAL_NOUN, lineDetail, linePrice } from "@/lib/lineText";
import { QuantityInput } from "@/components/QuantityInput";

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const fmt = (cents: number) => euro.format(cents / 100);

/** Preis eines Eintrags in der Liste (nur Modus "sofort"). */
function itemPrice(item: PublicItem): string | null {
  if (item.singleCents === undefined) return null;
  if (item.priceType === "surcharge") {
    return item.surchargePercent ? `+${String(item.surchargePercent).replace(".", ",")} %` : `+${fmt(item.singleCents)}`;
  }
  const unit = item.priceType === "quantity" ? ` / ${item.unit ?? "Einheit"}` : "";
  const interval = item.interval ? ` / ${INTERVAL_NOUN[item.interval]}` : "";
  return `${item.priceFrom ? "ab " : ""}${fmt(item.singleCents)}${unit}${interval}`;
}

type Step = "select" | "contact" | "done";

interface Props {
  tenant: PublicTenant;
  catalog: PublicCatalog;
  formToken: string;
  embedded?: boolean;
}

const inputClass =
  "w-full rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-base text-gray-900 dark:text-gray-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-main-color";

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function PriceText({ view, loading, item, count }: { view: PublicQuoteView | null; loading: boolean; item: string; count: number }) {
  if (count === 0) return <span className="text-gray-600 dark:text-gray-300">Noch keine {item} gewählt</span>;
  if (loading) return <span className="text-gray-600 dark:text-gray-300">Preis wird berechnet …</span>;
  if (!view) return <span className="text-gray-600 dark:text-gray-300">Preis derzeit nicht verfügbar</span>;
  if (view.mode === "immediate") {
    const saving = view.singleTotalCents - view.totalCents;
    const from = view.priceFrom ? "ab " : "";
    const onlyRecurring = view.totalCents === 0 && view.recurring.length > 0;
    return (
      <span>
        {!onlyRecurring && <strong className="text-xl">{from}{fmt(view.totalCents)}</strong>}
        {view.recurring.map((r) => (
          <span key={r.interval} className={onlyRecurring ? "block text-xl font-bold" : "block text-sm font-semibold"}>
            {onlyRecurring ? "" : "zzgl. "}{INTERVAL_ADJECTIVE[r.interval]} {from}{fmt(r.totalCents)}
          </span>
        ))}
        {saving > 0 && <span className="block text-sm text-gray-600 dark:text-gray-300">statt {fmt(view.singleTotalCents)} einzeln</span>}
      </span>
    );
  }
  if (view.mode === "range") {
    return (
      <span>
        {(view.highCents > 0 || view.recurring.length === 0) && (
          <strong className="text-xl">
            ca. {fmt(view.lowCents)} – {fmt(view.highCents)}
          </strong>
        )}
        {view.recurring.map((r) => (
          <span key={r.interval} className="block text-sm font-semibold">
            {INTERVAL_ADJECTIVE[r.interval]} ca. {fmt(r.lowCents)} – {fmt(r.highCents)}
          </span>
        ))}
      </span>
    );
  }
  return <span className="text-gray-700 dark:text-gray-200">Den Preis erhalten Sie nach Angabe Ihrer Kontaktdaten.</span>;
}

export default function PublicCalculator({ tenant, catalog, formToken, embedded = false }: Props) {
  const ids = useId();
  const { terms, dimension } = tenant.vocabulary;
  const genders = catalog.genders.map((g) => g.gender);
  const [gender, setGender] = useState(genders[0] ?? "");
  const [selected, setSelected] = useState<string[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const conditions = useMemo(() => indexConditions(catalog.conditions ?? []), [catalog.conditions]);
  const [view, setView] = useState<PublicQuoteView | null>(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState<Step>("select");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<PublicQuoteView | null>(null);
  const [form, setForm] = useState({
    kind: "inquiry" as "inquiry" | "appointment",
    name: "",
    email: "",
    phone: "",
    message: "",
    preferredDate: "",
    preferredTime: "",
    consent: false,
    website: "", // Honeypot
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const contactHeading = useRef<HTMLHeadingElement>(null);
  const doneHeading = useRef<HTMLHeadingElement>(null);

  const categories = useMemo(() => catalog.genders.find((g) => g.gender === gender)?.categories ?? [], [catalog, gender]);
  const nameById = useMemo(() => new Map(categories.flatMap((c) => c.items.map((i) => [i.id, i.name] as const))), [categories]);
  const itemById = useMemo(() => new Map(categories.flatMap((c) => c.items.map((i) => [i.id, i] as const))), [categories]);
  /** Mengen nur für gewählte Mengen-Leistungen (Standard: Minimum) */
  const selectedQuantities = useMemo(
    () =>
      Object.fromEntries(
        selected
          .map((id) => itemById.get(id))
          .filter((i): i is PublicItem => Boolean(i?.quantity))
          .map((i) => [i.id, quantities[i.id] ?? i.quantity!.min])
      ),
    [selected, itemById, quantities]
  );

  // Preis vom Server (entprellt). Ohne Auswahl keine Anfrage.
  useEffect(() => {
    if (selected.length === 0) {
      setView(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/public/${encodeURIComponent(tenant.slug)}/quote`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ serviceIds: selected, gender, quantities: selectedQuantities }),
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Preis konnte nicht berechnet werden");
        setView(data);
        setError(null);
      } catch (e) {
        if ((e as Error).name !== "AbortError") setError((e as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [selected, gender, tenant.slug, selectedQuantities]);

  // Klicks vor dem Laden des JavaScripts (langsame Verbindung) übernehmen: Der Browser hat die
  // Häkchen schon gesetzt, React kennt sie noch nicht – sonst stimmen Anzeige und Auswahl nicht überein.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const pickedGender = root.querySelector<HTMLInputElement>("input[data-gender]:checked")?.dataset.gender;
    const pre = [...root.querySelectorAll<HTMLInputElement>("input[data-service-id]:checked")].map((el) => el.dataset.serviceId!);
    if (pickedGender && pickedGender !== gender) {
      setGender(pickedGender);
      return;
    }
    if (pre.length > 0) setSelected(sanitizeSelection(pre, conditions));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur einmal nach dem Laden
  }, []);

  // Widget: Höhe an die einbettende Seite melden (enthält keine Daten).
  useEffect(() => {
    if (!embedded || !rootRef.current || window.parent === window) return;
    const post = () => window.parent.postMessage({ type: "gentlecalc:height", height: document.documentElement.scrollHeight }, "*");
    const observer = new ResizeObserver(post);
    observer.observe(rootRef.current);
    post();
    return () => observer.disconnect();
  }, [embedded]);

  useEffect(() => {
    if (step === "contact") contactHeading.current?.focus();
    if (step === "done") doneHeading.current?.focus();
  }, [step]);

  const nameOf = (id: string) => nameById.get(id) ?? "eine andere Leistung";
  const toggle = (id: string) => {
    const r = toggleSelection(selected, id, conditions, new Set(itemById.keys()), nameOf);
    if (r.blocked) {
      setNotice(r.blocked);
      return;
    }
    setSelected(r.selection);
    const parts = [
      r.added.length ? `Automatisch hinzugefügt: ${r.added.map(nameOf).join(", ")}` : "",
      r.removed.length ? `Entfernt: ${r.removed.map(nameOf).join(", ")}` : "",
    ].filter(Boolean);
    setNotice(parts.length ? parts.join(" · ") : null);
  };
  const changeGender = (g: string) => {
    setGender(g);
    setSelected([]);
    setNotice(null);
  };
  const selectedSet = new Set(selected);
  const update = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/${encodeURIComponent(tenant.slug)}/leads`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...form,
          preferredDate: form.kind === "appointment" ? form.preferredDate : undefined,
          preferredTime: form.kind === "appointment" ? form.preferredTime : undefined,
          serviceIds: selected,
          quantities: selectedQuantities,
          gender,
          formToken,
          source: embedded ? "widget" : "page",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Senden fehlgeschlagen. Bitte versuchen Sie es erneut.");
      setResult(data.quote ?? null);
      setStep("done");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const privacyHref = tenant.hasPrivacyNotice ? `/${tenant.slug}/datenschutz` : "/datenschutz";
  const linkTarget = embedded ? { target: "_blank", rel: "noopener noreferrer" } : {};

  return (
    <div ref={rootRef} className={`min-h-0 bg-background text-foreground ${embedded ? "" : "min-h-screen"}`}>
      <div className={`mx-auto max-w-3xl px-4 py-4 sm:py-6 ${embedded ? "pb-6" : "pb-32 sm:pb-8"}`}>
        {!embedded && (
          <header className="mb-4 flex items-center justify-between gap-3">
            <TenantLogo name={tenant.name} logoUrl={tenant.logoUrl} />
          </header>
        )}
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-gray-100">Preisrechner</h1>
        <p className="mt-1 text-gray-600 dark:text-gray-300">
          Wählen Sie die gewünschten {terms.items} und senden Sie uns unverbindlich eine Anfrage.
        </p>

        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-red-800 dark:bg-red-950 dark:text-red-200 dark:border-red-800">
            {error}
          </p>
        )}

        {step === "select" && (
          <>
            {genders.length > 1 && dimension && (
              <fieldset className="mt-5">
                <legend className="mb-2 font-medium text-gray-800 dark:text-gray-100">{dimension.label}</legend>
                <div className="flex flex-wrap gap-2">
                  {genders.map((g) => (
                    <label
                      key={g}
                      className={`cursor-pointer rounded-full border px-4 py-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-main-color ${
                        g === gender ? "border-main-color bg-main-color text-white" : "border-gray-300 dark:border-gray-600"
                      }`}
                    >
                      <input type="radio" name={`${ids}-gender`} value={g} data-gender={g} checked={g === gender} onChange={() => changeGender(g)} className="sr-only" />
                      {g}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            {categories.length === 0 && <p className="mt-6 text-gray-600 dark:text-gray-300">Aktuell sind keine Leistungen online verfügbar.</p>}

            {categories.map((cat) => (
              <fieldset key={cat.name} className="mt-6">
                <legend className="mb-2 text-lg font-semibold text-gray-900 dark:text-gray-100">{cat.name}</legend>
                <ul className="divide-y divide-gray-200 dark:divide-gray-700 rounded-lg border border-gray-200 dark:border-gray-700">
                  {cat.items.filter((item) => selectedSet.has(item.id) || isVisible(item.id, selectedSet, conditions)).map((item) => {
                    const checked = selected.includes(item.id);
                    const price = itemPrice(item);
                    const req = [...(conditions.requires.get(item.id) ?? [])].map(nameOf);
                    const exc = [...(conditions.excludes.get(item.id) ?? [])].map(nameOf);
                    const hint = [
                      item.minCents ? `mindestens ${fmt(item.minCents)}` : "",
                      item.interval && !price ? INTERVAL_ADJECTIVE[item.interval] : "",
                      req.length ? `nur mit ${req.join(", ")}` : "",
                      exc.length ? `nicht mit ${exc.join(", ")}` : "",
                    ].filter(Boolean);
                    return (
                      <li key={item.id}>
                        <label className="flex min-h-[48px] cursor-pointer items-center gap-3 px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-800">
                          <input
                            type="checkbox"
                            data-service-id={item.id}
                            checked={checked}
                            onChange={() => toggle(item.id)}
                            className="h-5 w-5 shrink-0 accent-main-color"
                          />
                          <span className="flex-1 min-w-0 break-words text-gray-900 dark:text-gray-100">
                            {item.name}
                            {item.isPackage && (
                              <span className="ml-2 rounded bg-secondary-color/20 px-1.5 py-0.5 text-xs font-medium text-gray-800 dark:text-gray-100">Paket</span>
                            )}
                            {item.isExample && (
                              <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">Beispielpreis</span>
                            )}
                            {hint.length > 0 && <span className="block text-xs text-gray-600 dark:text-gray-400">{hint.join(" · ")}</span>}
                          </span>
                          {price && <span className="shrink-0 text-right tabular-nums text-gray-700 dark:text-gray-200">{price}</span>}
                        </label>
                        {checked && item.quantity && (
                          <div className="px-3 pb-3 pl-11">
                            <QuantityInput
                              name={item.name}
                              unit={item.unit}
                              limits={item.quantity}
                              value={selectedQuantities[item.id] ?? item.quantity.min}
                              onChange={(q) => setQuantities((all) => ({ ...all, [item.id]: q }))}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            ))}

            {notice && (
              <p role="status" data-testid="condition-notice" className="mt-4 rounded-lg border border-main-color/40 px-3 py-2 text-sm text-gray-700 dark:text-gray-200">
                {notice}
              </p>
            )}

            {view?.mode === "immediate" && view.lines.some((l) => l.unitCents < l.singleCents) && (
              <p className="mt-4 text-sm text-gray-600 dark:text-gray-300">Ab mehreren {terms.items} gilt ein günstigerer Staffelpreis.</p>
            )}

            {/* Zusammenfassung: auf dem Handy fest unten, sonst unter der Liste */}
            {/* Im Widget passt sich das iframe der Inhaltshöhe an – dort wäre "fixed" wirkungslos. */}
            <div
              className={`border-gray-200 bg-background/95 px-4 py-3 dark:border-gray-700 ${
                embedded
                  ? "mt-6 rounded-lg border"
                  : "fixed inset-x-0 bottom-0 z-10 border-t shadow-lg backdrop-blur sm:static sm:mt-6 sm:rounded-lg sm:border sm:shadow-none"
              }`}
            >
              <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3">
                <div aria-live="polite" aria-atomic="true" className="min-w-0">
                  <span className="sr-only">Gesamtpreis: </span>
                  {selected.length > 0 && (
                    <span className="block text-sm text-gray-600 dark:text-gray-300">
                      {selected.length} {selected.length === 1 ? terms.item : terms.items}
                    </span>
                  )}
                  <PriceText view={view} loading={loading} item={terms.item} count={selected.length} />
                </div>
                <button
                  type="button"
                  disabled={selected.length === 0}
                  onClick={() => setStep("contact")}
                  className="rounded-lg bg-main-color px-5 py-3 font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-main-color"
                >
                  Anfrage senden
                </button>
              </div>
            </div>
          </>
        )}

        {step === "contact" && (
          <form onSubmit={submit} className="mt-6 space-y-4" noValidate={false}>
            <h2 ref={contactHeading} tabIndex={-1} className="text-xl font-semibold text-gray-900 dark:text-gray-100 focus:outline-none">
              Ihre Kontaktdaten
            </h2>
            <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 text-sm">
              <p className="font-medium">Ihre Auswahl ({selected.length}):</p>
              <p className="text-gray-700 dark:text-gray-300 break-words">{selected.map((id) => nameById.get(id)).join(", ")}</p>
              <p className="mt-1">
                <PriceText view={view} loading={loading} item={terms.item} count={selected.length} />
              </p>
              <button type="button" onClick={() => setStep("select")} className="mt-2 text-main-color underline">
                Auswahl ändern
              </button>
            </div>

            <fieldset>
              <legend className="mb-2 font-medium">Ihr Anliegen</legend>
              <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
                <label className="flex items-center gap-2">
                  <input type="radio" name={`${ids}-kind`} checked={form.kind === "inquiry"} onChange={() => update("kind", "inquiry")} className="h-4 w-4 accent-main-color" />
                  Unverbindliche Anfrage
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" name={`${ids}-kind`} checked={form.kind === "appointment"} onChange={() => update("kind", "appointment")} className="h-4 w-4 accent-main-color" />
                  Terminwunsch
                </label>
              </div>
            </fieldset>

            <div>
              <label htmlFor={`${ids}-name`} className="mb-1 block font-medium">Name *</label>
              <input id={`${ids}-name`} required minLength={2} maxLength={100} autoComplete="name" value={form.name} onChange={(e) => update("name", e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor={`${ids}-email`} className="mb-1 block font-medium">E-Mail *</label>
              <input id={`${ids}-email`} type="email" required maxLength={200} autoComplete="email" value={form.email} onChange={(e) => update("email", e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor={`${ids}-phone`} className="mb-1 block font-medium">Telefon (optional)</label>
              <input id={`${ids}-phone`} type="tel" maxLength={40} autoComplete="tel" value={form.phone} onChange={(e) => update("phone", e.target.value)} className={inputClass} />
            </div>

            {form.kind === "appointment" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor={`${ids}-date`} className="mb-1 block font-medium">Wunschdatum *</label>
                  <input id={`${ids}-date`} type="date" required min={todayIso()} value={form.preferredDate} onChange={(e) => update("preferredDate", e.target.value)} className={inputClass} />
                </div>
                <div>
                  <label htmlFor={`${ids}-time`} className="mb-1 block font-medium">Tageszeit</label>
                  <select id={`${ids}-time`} value={form.preferredTime} onChange={(e) => update("preferredTime", e.target.value)} className={inputClass}>
                    <option value="">egal</option>
                    <option value="morning">vormittags</option>
                    <option value="afternoon">nachmittags</option>
                    <option value="evening">abends</option>
                  </select>
                </div>
              </div>
            )}

            <div>
              <label htmlFor={`${ids}-message`} className="mb-1 block font-medium">Nachricht (optional)</label>
              <textarea id={`${ids}-message`} rows={4} maxLength={2000} value={form.message} onChange={(e) => update("message", e.target.value)} className={inputClass} />
            </div>

            {/* Honeypot: für Menschen unsichtbar und nicht erreichbar */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label htmlFor={`${ids}-website`}>Website</label>
              <input id={`${ids}-website`} tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => update("website", e.target.value)} />
            </div>

            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" required checked={form.consent} onChange={(e) => update("consent", e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-main-color" />
              <span>
                Ich bin einverstanden, dass {tenant.name} meine Angaben zur Bearbeitung meiner Anfrage verarbeitet und mich dazu kontaktiert. Details in der{" "}
                <Link href={privacyHref} {...linkTarget} className="text-main-color underline">Datenschutzerklärung</Link>. *
              </span>
            </label>

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
              <button type="button" onClick={() => setStep("select")} className="rounded-lg border border-gray-300 dark:border-gray-600 px-5 py-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-main-color">
                Zurück
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-main-color px-5 py-3 font-semibold text-white hover:opacity-90 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-main-color"
              >
                {submitting ? "Wird gesendet …" : form.kind === "appointment" ? "Terminwunsch senden" : "Anfrage senden"}
              </button>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">* Pflichtfeld. Alle Preise sind unverbindlich.</p>
          </form>
        )}

        {step === "done" && (
          <section className="mt-6 space-y-3" aria-labelledby={`${ids}-done`}>
            <h2 id={`${ids}-done`} ref={doneHeading} tabIndex={-1} className="text-xl font-semibold text-gray-900 dark:text-gray-100 focus:outline-none">
              Vielen Dank für Ihre Anfrage!
            </h2>
            <p>Wir haben Ihnen eine Bestätigung per E-Mail geschickt und melden uns so bald wie möglich.</p>
            {result?.mode === "immediate" && (
              <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3">
                <ul className="text-sm">
                  {result.lines.map((l) => (
                    <li key={l.serviceId} className="flex justify-between gap-3 py-0.5">
                      <span className="break-words">
                        {l.name}
                        {lineDetail(l) && <span className="block text-xs text-gray-500 dark:text-gray-400">{lineDetail(l)}</span>}
                      </span>
                      <span className="tabular-nums text-right">{linePrice(l)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 flex justify-between font-semibold">
                  <span>Voraussichtlicher Preis</span>
                  <span className="tabular-nums">{result.priceFrom ? "ab " : ""}{fmt(result.totalCents)}</span>
                </p>
                {result.recurring.map((r) => (
                  <p key={r.interval} className="flex justify-between font-semibold">
                    <span>zzgl. {INTERVAL_ADJECTIVE[r.interval]}</span>
                    <span className="tabular-nums">{result.priceFrom ? "ab " : ""}{fmt(r.totalCents)}</span>
                  </p>
                ))}
              </div>
            )}
            {result?.mode === "range" && (
              <p>
                Voraussichtlicher Preis: <strong>ca. {fmt(result.lowCents)} – {fmt(result.highCents)}</strong>
                {result.recurring.map((r) => (
                  <span key={r.interval}>, zzgl. {INTERVAL_ADJECTIVE[r.interval]} ca. {fmt(r.lowCents)} – {fmt(r.highCents)}</span>
                ))}
              </p>
            )}
            <p className="text-xs text-gray-500 dark:text-gray-400">Alle Preise sind unverbindlich.</p>
          </section>
        )}

        <footer className="mt-10 flex flex-wrap gap-4 text-sm text-gray-500 dark:text-gray-400">
          <Link href="/impressum" {...linkTarget} className="underline">Impressum</Link>
          <Link href={privacyHref} {...linkTarget} className="underline">Datenschutz</Link>
          <span>Preisrechner von Gentle Calc</span>
        </footer>
      </div>
    </div>
  );
}
