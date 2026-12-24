"use client";

import { useEffect, useState } from "react";
import { ExternalLink, Loader2, RotateCcw, Plus } from "lucide-react";

interface Demo {
  industry: string;
  label: string;
  slug: string;
  tenant: { id: string; isDemo: boolean; updatedAt: string; inTrash: boolean } | null;
}

export default function DemoList() {
  const [demos, setDemos] = useState<Demo[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const res = await fetch("/api/platform/demos");
    setDemos(res.ok ? await res.json() : []);
  };
  useEffect(() => {
    load();
  }, []);

  const reset = async (d: Demo) => {
    if (d.tenant && !confirm(`Demo „${d.label}“ zurücksetzen? Kunden, Angebote, Anfragen und Änderungen darin gehen verloren.`)) return;
    setBusy(d.industry);
    setMessage(null);
    const res = await fetch("/api/platform/demos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ industry: d.industry }) });
    const body = await res.json().catch(() => ({}));
    setBusy(null);
    setMessage(res.ok ? { ok: true, text: `${d.label}: ${body.created ? "angelegt" : "zurückgesetzt"} (${body.services} Leistungen).` } : { ok: false, text: body.error || "Fehlgeschlagen" });
    load();
  };

  if (!demos) return <Loader2 className="animate-spin" aria-label="Lädt" />;
  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Je Branche ein Demo-Mandant mit Beispielpreisen und eingeschaltetem öffentlichem Rechner. Demos zählen nicht in die Kennzahlen-Summen und haben keine Tarif-Limits.
      </p>
      <div aria-live="polite">{message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-300"}>{message.text}</p>}</div>
      <ul className="grid gap-3 md:grid-cols-2">
        {demos.map((d) => (
          <li key={d.industry} className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-2" data-testid={`demo-${d.industry}`}>
            <p className="font-semibold">{d.label}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              /{d.slug} · {d.tenant ? (d.tenant.inTrash ? "im Papierkorb" : d.tenant.isDemo ? `zuletzt geändert ${new Date(d.tenant.updatedAt).toLocaleString("de-DE")}` : "Slug gehört einem echten Mandanten") : "noch nicht angelegt"}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy !== null || (d.tenant !== null && (!d.tenant.isDemo || d.tenant.inTrash))}
                onClick={() => reset(d)}
                className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-white disabled:opacity-50"
              >
                {busy === d.industry ? <Loader2 size={14} className="animate-spin" aria-hidden /> : d.tenant ? <RotateCcw size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
                {d.tenant ? "Zurücksetzen" : "Anlegen"}
              </button>
              {d.tenant?.isDemo && !d.tenant.inTrash && (
                <>
                  <a href={`/${d.slug}`} target="_blank" rel="noopener" className="flex items-center gap-1 rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-1.5">
                    Beratung <ExternalLink size={14} aria-hidden />
                  </a>
                  <a href={`/p/${d.slug}`} target="_blank" rel="noopener" className="flex items-center gap-1 rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-1.5">
                    Öffentlich <ExternalLink size={14} aria-hidden />
                  </a>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
