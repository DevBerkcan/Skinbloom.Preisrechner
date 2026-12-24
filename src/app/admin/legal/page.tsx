"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ExternalLink, Loader2, Save } from "lucide-react";
import { LEGAL_PAGE_KEYS, type LegalPageKey } from "@/lib/privacyText";

const TITLES: Record<LegalPageKey, string> = { impressum: "Impressum", datenschutz: "Datenschutzerklärung" };

/** Rechtstexte der Plattform pflegen (öffentlich unter /impressum und /datenschutz). */
export default function LegalAdminPage() {
  const [texts, setTexts] = useState<Record<LegalPageKey, string> | null>(null);
  const [saving, setSaving] = useState<LegalPageKey | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/legal")
      .then((r) => (r.ok ? r.json() : null))
      .then((t) => t && setTexts(t));
  }, []);

  const save = async (key: LegalPageKey) => {
    if (!texts) return;
    setSaving(key);
    setMessage(null);
    const res = await fetch("/api/legal", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, content: texts[key] }),
    });
    const data = await res.json().catch(() => ({}));
    setMessage(res.ok ? `${TITLES[key]} gespeichert.` : data.error || "Fehler beim Speichern");
    setSaving(null);
  };

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 p-4 md:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex items-center gap-4">
          <Link href="/admin/tenants" className="flex items-center gap-1 text-main-color hover:underline">
            <ArrowLeft size={18} /> Zurück
          </Link>
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Rechtstexte</h1>
        </div>
        {message && (
          <p role="status" className="text-sm text-gray-700 dark:text-gray-200">
            {message}
          </p>
        )}
        {!texts ? (
          <Loader2 className="animate-spin text-main-color" />
        ) : (
          LEGAL_PAGE_KEYS.map((key) => (
            <section key={key} className="bg-white dark:bg-gray-800 rounded-xl p-6 border border-gray-200 dark:border-gray-700">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold text-lg text-gray-800 dark:text-gray-100">{TITLES[key]}</h2>
                <a href={`/${key}`} target="_blank" rel="noopener noreferrer" className="text-sm text-main-color flex items-center gap-1 hover:underline">
                  Öffentliche Seite <ExternalLink size={14} />
                </a>
              </div>
              <textarea
                aria-label={TITLES[key]}
                rows={12}
                value={texts[key]}
                onChange={(e) => setTexts({ ...texts, [key]: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-white rounded-lg font-mono text-sm"
              />
              <button
                onClick={() => save(key)}
                disabled={saving !== null}
                className="mt-3 px-4 py-2 bg-main-color text-white rounded-lg hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
              >
                {saving === key ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                Speichern
              </button>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
