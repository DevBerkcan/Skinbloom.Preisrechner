"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2 } from "lucide-react";
import type { TenantMetrics } from "@/lib/metrics";

const PERIODS = [7, 30, 90, 365] as const;
const euro = (cents: number) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const percent = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)} %`);
const STATUS_LABELS: Record<string, string> = { new: "Neu", contacted: "Kontaktiert", appointment: "Termin", won: "Gewonnen", lost: "Verloren" };

export function PeriodSelect({ days, onChange }: { days: number; onChange: (d: number) => void }) {
  return (
    <label className="text-sm flex items-center gap-2">
      Zeitraum
      <select value={days} onChange={(e) => onChange(Number(e.target.value))} className="rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1">
        {PERIODS.map((p) => (
          <option key={p} value={p}>
            {p === 365 ? "12 Monate" : `${p} Tage`}
          </option>
        ))}
      </select>
    </label>
  );
}

function Tile({ label, value, hint, testId }: { label: string; value: string; hint?: string; testId?: string }) {
  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4">
      <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
      <p data-testid={testId} className="mt-1 text-2xl font-bold text-gray-900 dark:text-gray-100 tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
}

export function MetricsTiles({ m }: { m: TenantMetrics }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Tile label="Angebote" value={String(m.offers.count)} hint={`${m.offers.sent} per E-Mail, ${m.offers.accepted} angenommen`} testId="metric-offers" />
        <Tile label="Angebotssumme" value={euro(m.offers.totalCents)} hint={`Ø ${euro(m.offers.averageCents)} (einmalig)`} testId="metric-offer-sum" />
        <Tile label="Anfragen" value={String(m.leads.count)} hint={`${m.leads.widget} über das Widget`} testId="metric-leads" />
        <Tile label="Abschlussquote" value={percent(m.leads.winRate)} hint="gewonnen / entschieden" testId="metric-winrate" />
        <Tile label="Neue Kunden" value={String(m.customers.new)} hint={`${m.customers.total} insgesamt`} testId="metric-customers" />
        <Tile label="Leistungen" value={String(m.services.active)} hint={m.services.examples ? `${m.services.examples} Beispielpreise ungeprüft` : "alle Preise geprüft"} />
        <Tile label="Team" value={String(m.team.members)} hint={m.team.pendingInvites ? `${m.team.pendingInvites} Einladung(en) offen` : undefined} />
        <Tile label="Online-Rechner" value={m.publicEnabled ? "an" : "aus"} />
      </div>
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4">
        <h2 className="font-semibold mb-2">Anfragen nach Status</h2>
        <table className="w-full text-sm">
          <tbody>
            {Object.entries(m.leads.byStatus).map(([status, count]) => (
              <tr key={status} className="border-t border-gray-100 dark:border-gray-800">
                <th scope="row" className="py-1.5 text-left font-normal">{STATUS_LABELS[status] ?? status}</th>
                <td className="py-1.5 text-right tabular-nums">{count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Kennzahlen des eigenen Mandanten */
export default function MetricsView({ slug }: { slug: string }) {
  const [days, setDays] = useState(30);
  const [m, setM] = useState<TenantMetrics | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setM(null);
    fetch(`/api/tenants/${slug}/metrics?days=${days}`)
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || "Laden fehlgeschlagen");
        setM(body);
      })
      .catch((e: Error) => setError(e.message));
  }, [slug, days]);

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-950 p-4 md:p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link href={`/${slug}`} className="flex items-center gap-1 text-main-color hover:underline">
            <ArrowLeft size={18} aria-hidden /> Rechner
          </Link>
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Kennzahlen</h1>
          <div className="ml-auto">
            <PeriodSelect days={days} onChange={setDays} />
          </div>
        </div>
        {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
        {m ? <MetricsTiles m={m} /> : !error && <Loader2 className="animate-spin" aria-label="Lädt" />}
        <p className="text-xs text-gray-500 dark:text-gray-400">Nur Zählwerte – keine Kundendaten. Angebotssummen ohne wiederkehrende Beträge.</p>
      </div>
    </main>
  );
}
