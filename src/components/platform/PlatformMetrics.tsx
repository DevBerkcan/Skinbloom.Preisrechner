"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import type { TenantMetrics } from "@/lib/metrics";
import { PeriodSelect } from "@/components/admin/MetricsView";

interface Row {
  tenant: { id: string; name: string; slug: string; isActive: boolean; isDemo: boolean; plan: string; industry: string };
  metrics: TenantMetrics;
}
interface Data {
  days: number;
  totals: { tenants: number; offers: number; offerTotalCents: number; leads: number; won: number; newCustomers: number };
  rows: Row[];
}

const euro = (cents: number) => (cents / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)} %`);

export default function PlatformMetrics() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    setData(null);
    fetch(`/api/platform/metrics?days=${days}`).then(async (r) => r.ok && setData(await r.json()));
  }, [days]);

  return (
    <div className="space-y-4">
      <PeriodSelect days={days} onChange={setDays} />
      {!data ? (
        <Loader2 className="animate-spin" aria-label="Lädt" />
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              ["Mandanten", String(data.totals.tenants)],
              ["Angebote", String(data.totals.offers)],
              ["Angebotssumme", euro(data.totals.offerTotalCents)],
              ["Anfragen", String(data.totals.leads)],
              ["Neue Kunden", String(data.totals.newCustomers)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
                <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">Summen ohne Demo-Mandanten.</p>
          <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 dark:bg-gray-700/50 text-left">
                <tr>
                  <th className="px-3 py-2">Mandant</th>
                  <th className="px-3 py-2 text-right">Angebote</th>
                  <th className="px-3 py-2 text-right">Summe</th>
                  <th className="px-3 py-2 text-right">Anfragen</th>
                  <th className="px-3 py-2 text-right">Quote</th>
                  <th className="px-3 py-2 text-right">Kunden neu</th>
                  <th className="px-3 py-2 text-right">Leistungen</th>
                  <th className="px-3 py-2">Letzter Login</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map(({ tenant: t, metrics: m }) => (
                  <tr key={t.id} className="border-t border-gray-100 dark:border-gray-700" data-testid={`metrics-${t.slug}`}>
                    <td className="px-3 py-2">
                      <Link href={`/admin/tenants/${t.id}`} className="font-medium hover:underline">{t.name}</Link>
                      {t.isDemo && <span className="ml-1 text-xs text-blue-700 dark:text-blue-300">Demo</span>}
                      {!t.isActive && <span className="ml-1 text-xs text-red-600">inaktiv</span>}
                      <span className="block text-xs text-gray-500">{t.industry} · {t.plan}</span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{m.offers.count}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{euro(m.offers.totalCents)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{m.leads.count}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{pct(m.leads.winRate)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{m.customers.new}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {m.services.active}
                      {m.services.examples > 0 && <span className="text-amber-700 dark:text-amber-300"> ({m.services.examples} Bsp.)</span>}
                    </td>
                    <td className="px-3 py-2">{m.team.lastLoginAt ? new Date(m.team.lastLoginAt).toLocaleDateString("de-DE") : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
