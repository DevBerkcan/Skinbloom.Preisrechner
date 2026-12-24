"use client";

import Link from "next/link";
import { useState } from "react";
import { TenantLogo } from "@/components/TenantLogo";
import { downloadPDF, generateQuotePDF } from "@/lib/pdfGenerator";
import { offerAmounts } from "@/lib/offerAmounts";
import { INTERVAL_ADJECTIVE, lineDetail, linePrice } from "@/lib/lineText";
import type { QuoteLine, RecurringTotal } from "@/lib/quote";
import type { Vocabulary } from "@/lib/terms";

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const fmt = (cents: number) => euro.format(cents / 100);
const date = (iso: string) => new Date(iso).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });

interface Props {
  token: string;
  tenant: {
    slug: string;
    name: string;
    logoUrl: string | null;
    mainColor: string;
    contactEmail: string | null;
    contactPhone: string | null;
    website: string | null;
    hasPrivacyNotice: boolean;
    vocabulary: Vocabulary;
  };
  offer: {
    recipientName: string;
    gender: string;
    createdAt: string;
    validUntil: string | null;
    acceptedAt: string | null;
    expired: boolean;
    lines: Omit<QuoteLine, "serviceId" | "category">[];
    recurring: RecurringTotal[];
    priceFrom: boolean;
    subtotalCents: number;
    discountBp: number;
    discountCents: number;
    totalCents: number;
  };
}

export default function AcceptOffer({ token, tenant, offer }: Props) {
  const [acceptedAt, setAcceptedAt] = useState(offer.acceptedAt);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/public/offers/accept", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Annahme fehlgeschlagen");
      setAcceptedAt(data.acceptedAt ?? new Date().toISOString());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const from = offer.priceFrom ? "ab " : "";
  const sum = [`${from}${fmt(offer.totalCents)}`, ...offer.recurring.map((r) => `zzgl. ${INTERVAL_ADJECTIVE[r.interval]} ${from}${fmt(r.totalCents)}`)].join(" ");

  const pdf = async () => {
    const { offerDate: _d, validUntil: _v, ...amounts } = offerAmounts({
      ...offer,
      lines: offer.lines.map((l) => ({ ...l, serviceId: "", category: "" })),
    });
    const blob = await generateQuotePDF({
      customerName: offer.recipientName,
      gender: offer.gender,
      ...amounts,
      date: new Date(offer.createdAt),
      validUntil: offer.validUntil ? new Date(offer.validUntil) : null,
      tenant,
    });
    downloadPDF(blob, `Angebot_${tenant.name.replace(/[^\p{L}\p{N}]+/gu, "_")}.pdf`);
  };

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-2xl px-4 py-6">
        <TenantLogo name={tenant.name} logoUrl={tenant.logoUrl} />
        <h1 className="mt-4 text-2xl font-bold">Ihr Angebot</h1>
        <p className="text-gray-600 dark:text-gray-300">
          {offer.recipientName && <>für {offer.recipientName} · </>}vom {date(offer.createdAt)}
          {offer.validUntil && <> · gültig bis {date(offer.validUntil)}</>}
        </p>

        <table className="mt-4 w-full text-left">
          <caption className="sr-only">Leistungen und Preise</caption>
          <thead>
            <tr className="border-b border-gray-300 dark:border-gray-600">
              <th scope="col" className="py-2">{tenant.vocabulary.terms.item}</th>
              <th scope="col" className="py-2 text-right">Preis</th>
            </tr>
          </thead>
          <tbody>
            {offer.lines.map((l, i) => (
              <tr key={i} className="border-b border-gray-100 dark:border-gray-800">
                <td className="py-2 pr-3 break-words">
                  {l.name}
                  {lineDetail(l) && <span className="block text-xs text-gray-500 dark:text-gray-400">{lineDetail(l)}</span>}
                </td>
                <td className="py-2 text-right tabular-nums">{linePrice(l)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {offer.discountCents > 0 && (
              <>
                <tr>
                  <td className="pt-2">Zwischensumme</td>
                  <td className="pt-2 text-right tabular-nums">{fmt(offer.subtotalCents)}</td>
                </tr>
                <tr>
                  <td>Rabatt ({String(offer.discountBp / 100).replace(".", ",")} %)</td>
                  <td className="text-right tabular-nums">−{fmt(offer.discountCents)}</td>
                </tr>
              </>
            )}
            <tr className="font-bold">
              <td className="pt-2">{offer.recurring.length > 0 ? "Einmalig" : "Gesamtbetrag"}</td>
              <td className="pt-2 text-right tabular-nums">{from}{fmt(offer.totalCents)}</td>
            </tr>
            {offer.recurring.map((r) => (
              <tr key={r.interval} className="font-bold">
                <td>Zzgl. {INTERVAL_ADJECTIVE[r.interval]}</td>
                <td className="text-right tabular-nums">{from}{fmt(r.totalCents)}</td>
              </tr>
            ))}
          </tfoot>
        </table>

        <div className="mt-6 space-y-3" aria-live="polite">
          {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
          {acceptedAt ? (
            <p className="rounded-lg border border-green-300 bg-green-50 p-3 text-green-900 dark:bg-green-950 dark:text-green-100 dark:border-green-800">
              Sie haben dieses Angebot am {date(acceptedAt)} angenommen. Vielen Dank! {tenant.name} meldet sich zur Terminabstimmung.
            </p>
          ) : offer.expired ? (
            <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950 dark:text-amber-100">
              Dieses Angebot ist abgelaufen. Bitte fordern Sie bei {tenant.name} ein neues an.
            </p>
          ) : (
            <>
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-1 h-5 w-5 accent-main-color" />
                <span>Ich möchte dieses Angebot über {sum} annehmen. {tenant.name} meldet sich zur Terminvereinbarung.</span>
              </label>
              <button
                type="button"
                onClick={accept}
                disabled={!confirm || busy}
                className="w-full sm:w-auto rounded-lg bg-main-color px-5 py-3 font-semibold text-white disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-main-color"
              >
                {busy ? "Wird gesendet …" : "Angebot annehmen"}
              </button>
            </>
          )}
          <button type="button" onClick={pdf} className="block text-main-color underline">
            Als PDF herunterladen
          </button>
        </div>

        <footer className="mt-10 flex flex-wrap gap-4 text-sm text-gray-500 dark:text-gray-400">
          <Link href="/impressum" className="underline">Impressum</Link>
          <Link href={tenant.hasPrivacyNotice ? `/${tenant.slug}/datenschutz` : "/datenschutz"} className="underline">Datenschutz</Link>
        </footer>
      </div>
    </main>
  );
}
