"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Copy, Loader2 } from "lucide-react";
import { PRICE_MODES, PRICE_MODE_LABELS, type PriceMode } from "@/lib/priceModes";

interface Settings {
  exampleCount?: number;
  publicEnabled: boolean;
  publicPriceMode: PriceMode;
  embedOrigins: string[];
  offerValidityDays: number;
  webhookUrl: string | null;
  webhookSecret: string | null;
  contactEmail: string | null;
  deliveries: { event: string; ok: boolean; statusCode: number | null; error: string | null; durationMs: number; createdAt: string }[];
}

const box = "rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-3";
const input = "w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2";

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <span className="block text-sm font-medium">{label}</span>
      <div className="mt-1 flex gap-2">
        <code className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap rounded bg-gray-100 dark:bg-gray-800 px-2 py-2 text-xs">{value}</code>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="flex items-center gap-1 rounded border border-gray-300 dark:border-gray-600 px-2 text-sm"
        >
          <Copy size={14} aria-hidden /> {copied ? "Kopiert" : "Kopieren"}
        </button>
      </div>
    </div>
  );
}

export default function OnlineSettings({ slug }: { slug: string }) {
  const [s, setS] = useState<Settings | null>(null);
  const [origins, setOrigins] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");

  const load = async () => {
    const res = await fetch(`/api/tenants/${slug}/public-settings`);
    const body = await res.json();
    if (!res.ok) return setMessage({ ok: false, text: body.error || "Laden fehlgeschlagen" });
    setS(body);
    setOrigins(body.embedOrigins.join("\n"));
    setWebhookUrl(body.webhookUrl ?? "");
  };
  useEffect(() => {
    setOrigin(window.location.origin);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const save = async (data: Record<string, unknown>) => {
    setBusy(true);
    setMessage(null);
    const res = await fetch(`/api/tenants/${slug}/public-settings`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage({ ok: false, text: body.error || "Speichern fehlgeschlagen" });
    setS((prev) => (prev ? { ...prev, ...body } : prev));
    setOrigins(body.embedOrigins.join("\n"));
    setWebhookUrl(body.webhookUrl ?? "");
    setMessage({ ok: true, text: "Gespeichert" });
  };
  const webhookAction = async (action: "rotate" | "test") => {
    setBusy(true);
    setMessage(null);
    const res = await fetch(`/api/tenants/${slug}/public-settings/webhook`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMessage({ ok: false, text: body.error || "Fehlgeschlagen" });
    if (action === "rotate") setS((p) => (p ? { ...p, webhookSecret: body.webhookSecret } : p));
    else setMessage({ ok: body.ok, text: body.ok ? `Test erfolgreich (HTTP ${body.statusCode})` : `Test fehlgeschlagen: ${body.error}` });
    if (action === "test") load();
  };

  if (!s) {
    return (
      <main className="p-6">
        {message ? <p role="alert">{message.text}</p> : <Loader2 className="animate-spin" aria-label="Lädt" />}
      </main>
    );
  }

  const publicUrl = `${origin}/p/${slug}`;
  const snippet = `<script src="${origin}/widget.js" data-tenant="${slug}" async></script>`;

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-950 p-4 md:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link href={`/${slug}/admin/leads`} className="flex items-center gap-1 text-main-color hover:underline">
            <ArrowLeft size={18} aria-hidden /> Anfragen
          </Link>
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Online-Rechner</h1>
        </div>
        <div aria-live="polite">
          {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-300"}>{message.text}</p>}
        </div>

        <section className={box} aria-labelledby="sec-public">
          <h2 id="sec-public" className="text-lg font-semibold">Öffentlicher Rechner</h2>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.publicEnabled} disabled={busy} onChange={(e) => save({ publicEnabled: e.target.checked })} className="h-5 w-5 accent-main-color" />
            Öffentlich erreichbar (ohne Login, ohne Rabatte)
          </label>
          {(s.exampleCount ?? 0) > 0 && (
            <p role="note" data-testid="example-warning" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
              {s.exampleCount} aktive Leistung{s.exampleCount === 1 ? " hat" : "en haben"} noch Beispielpreise aus der Branchenvorlage.
              Bitte unter <Link href={`/${slug}/admin/services`} className="underline">Leistungen</Link> prüfen, bevor der Rechner öffentlich wird.
              Bis dahin steht dort „Beispielpreis“.
            </p>
          )}
          {s.publicEnabled && <CopyField label="Adresse" value={publicUrl} />}
          {!s.contactEmail && (
            <p className="text-sm text-amber-800 dark:text-amber-200">
              Hinweis: Beim Mandanten ist keine Kontakt-E-Mail hinterlegt – neue Anfragen erscheinen nur hier in der Liste, ohne Benachrichtigung.
            </p>
          )}
          <fieldset>
            <legend className="font-medium">Preisanzeige</legend>
            {PRICE_MODES.map((m) => (
              <label key={m} className="mt-1 flex items-center gap-2">
                <input type="radio" name="priceMode" checked={s.publicPriceMode === m} disabled={busy} onChange={() => save({ publicPriceMode: m })} className="h-4 w-4 accent-main-color" />
                {PRICE_MODE_LABELS[m]}
                {m === "range" && <span className="text-sm text-gray-500 dark:text-gray-400">(±10 %, auf 10 € gerundet)</span>}
              </label>
            ))}
          </fieldset>
          <div>
            <label htmlFor="validity" className="font-medium">Gültigkeit neuer Angebote (Tage)</label>
            <input
              id="validity"
              type="number"
              min={1}
              max={365}
              defaultValue={s.offerValidityDays}
              onBlur={(e) => Number(e.target.value) !== s.offerValidityDays && save({ offerValidityDays: Number(e.target.value) })}
              className={`${input} mt-1 max-w-[8rem]`}
            />
          </div>
        </section>

        <section className={box} aria-labelledby="sec-embed">
          <h2 id="sec-embed" className="text-lg font-semibold">Widget auf Ihrer Website</h2>
          <div>
            <label htmlFor="origins" className="font-medium">Freigegebene Domains (eine pro Zeile)</label>
            <p className="text-sm text-gray-600 dark:text-gray-300">Nur auf diesen Domains lässt sich das Widget einbetten, z. B. https://www.ihre-praxis.de oder https://*.ihre-praxis.de</p>
            <textarea id="origins" rows={3} value={origins} onChange={(e) => setOrigins(e.target.value)} className={`${input} mt-1 font-mono text-sm`} />
            <button type="button" disabled={busy} onClick={() => save({ embedOrigins: origins })} className="mt-1 rounded bg-main-color px-3 py-1.5 text-white disabled:opacity-50">
              Domains speichern
            </button>
          </div>
          <CopyField label="Einbettungscode" value={snippet} />
          {(!s.publicEnabled || s.embedOrigins.length === 0) && (
            <p className="text-sm text-amber-800 dark:text-amber-200">Das Widget funktioniert erst, wenn der Rechner öffentlich ist und mindestens eine Domain freigegeben ist.</p>
          )}
        </section>

        <section className={box} aria-labelledby="sec-webhook">
          <h2 id="sec-webhook" className="text-lg font-semibold">Webhook (z. B. Buchungssystem)</h2>
          <p className="text-sm text-gray-600 dark:text-gray-300">
            Bei neuen Anfragen, Statusänderungen und angenommenen Angeboten senden wir eine signierte JSON-Nachricht (POST) an diese Adresse. Die Nachricht enthält die Kontaktdaten der Anfrage.
          </p>
          <div>
            <label htmlFor="webhook" className="font-medium">Webhook-URL (https)</label>
            <input id="webhook" type="url" placeholder="https://…" value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} className={`${input} mt-1`} />
            <button type="button" disabled={busy} onClick={() => save({ webhookUrl: webhookUrl.trim() || null })} className="mt-1 rounded bg-main-color px-3 py-1.5 text-white disabled:opacity-50">
              URL speichern
            </button>
          </div>
          {s.webhookUrl && s.webhookSecret && (
            <>
              <CopyField label="Signatur-Geheimnis" value={s.webhookSecret} />
              <p className="text-xs text-gray-600 dark:text-gray-300">
                Prüfen: Header X-GentleCalc-Signature = &quot;sha256=&quot; + HMAC-SHA256(Geheimnis, X-GentleCalc-Timestamp + &quot;.&quot; + Body).
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => webhookAction("test")} className="rounded border border-main-color px-3 py-1.5 text-main-color disabled:opacity-50">Test senden</button>
                <button type="button" disabled={busy} onClick={() => confirm("Neues Geheimnis erzeugen? Das alte wird sofort ungültig.") && webhookAction("rotate")} className="rounded border border-gray-300 dark:border-gray-600 px-3 py-1.5 disabled:opacity-50">
                  Geheimnis erneuern
                </button>
              </div>
            </>
          )}
          {s.deliveries.length > 0 && (
            <div>
              <h3 className="font-medium">Letzte Zustellungen</h3>
              <ul className="mt-1 text-sm">
                {s.deliveries.map((d, i) => (
                  <li key={i} className={d.ok ? "text-green-800 dark:text-green-300" : "text-red-700 dark:text-red-300"}>
                    {new Date(d.createdAt).toLocaleString("de-DE")} · {d.event} · {d.ok ? `OK (${d.statusCode})` : `Fehler: ${d.error ?? d.statusCode}`} · {d.durationMs} ms
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
