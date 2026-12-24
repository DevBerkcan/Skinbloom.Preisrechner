"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronDown, ChevronUp, Globe, Loader2, Mail, Phone, RefreshCw, Trash2 } from "lucide-react";
import type { TenantConfig } from "@/components/homepage";
import { TenantProvider, useVocabulary } from "@/components/TenantContext";
import { linePrice, recurringText } from "@/lib/lineText";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmailButton } from "@/components/EmailButton";
import { PDFButton } from "@/components/PDFButton";
import { offerAmounts } from "@/lib/offerAmounts";
import type { LeadDto } from "@/lib/leadDto";
import { LEAD_KIND_LABELS, LEAD_STATUSES, LEAD_STATUS_LABELS, PREFERRED_TIME_LABELS, type LeadKind, type LeadStatus } from "@/lib/leads";

const euro = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const fmt = (cents: number) => euro.format(cents / 100);
const dateTime = (iso: string) => new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
const dateOnly = (iso: string) => new Date(iso).toLocaleDateString("de-DE");
const plainDate = (ymd: string) => ymd.split("-").reverse().join(".");

const STATUS_STYLES: Record<LeadStatus, string> = {
  new: "bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-100",
  contacted: "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100",
  appointment: "bg-purple-100 text-purple-900 dark:bg-purple-900/40 dark:text-purple-100",
  won: "bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-100",
  lost: "bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-100",
};

function LeadCard({ lead, open, onToggle, onChanged, onDelete }: {
  lead: LeadDto;
  open: boolean;
  onToggle: () => void;
  onChanged: (l: LeadDto) => void;
  onDelete: () => void;
}) {
  const dimensionLabel = useVocabulary().dimension?.label;
  const [note, setNote] = useState(lead.internalNote ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offer = lead.offers[0];
  const status = lead.status as LeadStatus;

  const patch = async (data: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/leads/${lead.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(body.error || "Speichern fehlgeschlagen");
    onChanged(body);
  };
  const newOffer = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/leads/${lead.id}/offer`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(body.error || "Angebot konnte nicht erstellt werden");
    onChanged({ ...lead, offers: [body, ...lead.offers] });
  };

  const expired = offer?.validUntil ? new Date(offer.validUntil) < new Date() : false;

  return (
    <li className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
      <div className="flex flex-wrap items-center gap-3 p-3">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {open ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
          <span className="min-w-0">
            <span className="block font-semibold text-gray-900 dark:text-gray-100 break-words">{lead.name}</span>
            <span className="block text-sm text-gray-600 dark:text-gray-300">
              {LEAD_KIND_LABELS[lead.kind as LeadKind] ?? lead.kind} · {dateTime(lead.createdAt)}
              {lead.source === "widget" && " · Widget"}
              {offer && ` · ${offer.priceFrom ? "ab " : ""}${fmt(offer.totalCents)}`}
              {offer?.acceptedAt && " · angenommen"}
            </span>
          </span>
        </button>
        <span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status] ?? ""}`}>{LEAD_STATUS_LABELS[status] ?? lead.status}</span>
        <label className="sr-only" htmlFor={`status-${lead.id}`}>Status von {lead.name}</label>
        <select
          id={`status-${lead.id}`}
          value={lead.status}
          disabled={busy}
          onChange={(e) => patch({ status: e.target.value })}
          className="rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm"
        >
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>{LEAD_STATUS_LABELS[s]}</option>
          ))}
        </select>
      </div>

      {open && (
        <div className="space-y-4 border-t border-gray-200 dark:border-gray-700 p-3 text-sm">
          {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
          <div className="flex flex-wrap gap-4">
            <a href={`mailto:${lead.email}`} className="flex items-center gap-1 text-main-color underline"><Mail size={14} aria-hidden />{lead.email}</a>
            {lead.phone && <a href={`tel:${lead.phone}`} className="flex items-center gap-1 text-main-color underline"><Phone size={14} aria-hidden />{lead.phone}</a>}
            {lead.gender && <span>{dimensionLabel ?? "Auswahl"}: {lead.gender}</span>}
          </div>
          {lead.kind === "appointment" && lead.preferredDate && (
            <p>
              <strong>Wunschtermin:</strong> {plainDate(lead.preferredDate)}
              {lead.preferredTime && ` (${PREFERRED_TIME_LABELS[lead.preferredTime as keyof typeof PREFERRED_TIME_LABELS] ?? lead.preferredTime})`}
            </p>
          )}
          {lead.message && <p className="whitespace-pre-wrap break-words border-l-4 border-gray-200 dark:border-gray-700 pl-3">{lead.message}</p>}

          <div>
            <h3 className="font-semibold">Angebote</h3>
            {lead.offers.length === 0 && <p className="text-gray-600 dark:text-gray-300">Keine Leistungen gewählt.</p>}
            <ul className="mt-1 space-y-2">
              {lead.offers.map((o, i) => (
                <li key={o.id} className={`rounded border border-gray-200 dark:border-gray-700 p-2 ${i > 0 ? "opacity-70" : ""}`}>
                  <p className="font-medium">
                    {o.priceFrom ? "ab " : ""}{fmt(o.totalCents)}{o.recurring.map((r) => ` ${recurringText(r, o.priceFrom)}`).join("")} · {dateOnly(o.createdAt)}
                    {o.validUntil && ` · gültig bis ${dateOnly(o.validUntil)}`}
                    {o.sentAt && ` · versendet ${dateOnly(o.sentAt)}`}
                    {o.acceptedAt && ` · angenommen ${dateOnly(o.acceptedAt)}`}
                  </p>
                  <p className="text-gray-600 dark:text-gray-300 break-words">{o.lines.map((l) => `${l.name} (${linePrice(l)})`).join(", ")}</p>
                  {i === 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <PDFButton customerName={lead.name} customerEmail={lead.email} customerPhone={lead.phone ?? undefined} gender={lead.gender ?? ""} {...offerAmounts(o)} />
                      {!o.acceptedAt && !expired && (
                        <EmailButton offerId={o.id} customerName={lead.name} customerEmail={lead.email} customerPhone={lead.phone ?? undefined} gender={lead.gender ?? ""} {...offerAmounts(o)} />
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {lead.offers.length > 0 && (
              <button type="button" onClick={newOffer} disabled={busy} className="mt-2 text-main-color underline disabled:opacity-50">
                {expired ? "Angebot abgelaufen – neues mit aktuellen Preisen erstellen" : "Neues Angebot mit aktuellen Preisen erstellen"}
              </button>
            )}
          </div>

          <div>
            <label htmlFor={`note-${lead.id}`} className="font-semibold">Interne Notiz</label>
            <textarea id={`note-${lead.id}`} rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 p-2" />
            <button type="button" onClick={() => patch({ internalNote: note })} disabled={busy || note === (lead.internalNote ?? "")} className="mt-1 rounded bg-main-color px-3 py-1.5 text-white disabled:opacity-50">
              Notiz speichern
            </button>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">Einwilligung erteilt am {dateTime(lead.consentAt)}</p>
          <button type="button" onClick={onDelete} className="flex items-center gap-1 text-red-700 dark:text-red-300 underline">
            <Trash2 size={14} aria-hidden /> Anfrage löschen
          </button>
        </div>
      )}
    </li>
  );
}

export default function LeadsManager({ tenant }: { tenant: TenantConfig }) {
  const search = useSearchParams();
  const [leads, setLeads] = useState<LeadDto[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<LeadStatus | "">("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(search.get("lead"));
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/tenants/${tenant.slug}/leads${filter ? `?status=${filter}` : ""}`);
    const body = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) return setError(body.error || "Anfragen konnten nicht geladen werden");
    setLeads(body.leads);
    setCounts(body.counts);
  }, [tenant.slug, filter]);

  useEffect(() => {
    load();
  }, [load]);

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const remove = async () => {
    if (!deleteId) return;
    const res = await fetch(`/api/leads/${deleteId}`, { method: "DELETE" });
    if (res.ok) {
      setLeads((l) => l.filter((x) => x.id !== deleteId));
      load();
    } else setError("Löschen fehlgeschlagen");
    setDeleteId(null);
  };

  return (
    <TenantProvider value={tenant}>
      <main className="min-h-screen bg-gray-50 dark:bg-gray-950 p-4 md:p-6">
        <div className="mx-auto max-w-5xl">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <Link href={`/${tenant.slug}`} className="flex items-center gap-1 text-main-color hover:underline">
                <ArrowLeft size={18} aria-hidden /> Zurück
              </Link>
              <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Anfragen</h1>
            </div>
            <div className="flex flex-wrap gap-2">
              {tenant.viewer?.role !== "staff" && (
                <Link href={`/${tenant.slug}/admin/online`} className="flex items-center gap-2 rounded-lg border border-main-color px-4 py-2 text-main-color hover:bg-main-color/10">
                  <Globe size={16} aria-hidden /> Online-Rechner
                </Link>
              )}
              <button type="button" onClick={load} className="flex items-center gap-2 rounded-lg bg-main-color px-4 py-2 text-white hover:opacity-90">
                <RefreshCw size={16} aria-hidden /> Aktualisieren
              </button>
            </div>
          </div>

          <div role="group" aria-label="Nach Status filtern" className="mb-4 flex flex-wrap gap-2">
            {([["", `Alle (${total})`], ...LEAD_STATUSES.map((s) => [s, `${LEAD_STATUS_LABELS[s]} (${counts[s] ?? 0})`])] as [LeadStatus | "", string][]).map(([value, label]) => (
              <button
                key={value || "all"}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={`rounded-full border px-3 py-1 text-sm ${filter === value ? "border-main-color bg-main-color text-white" : "border-gray-300 dark:border-gray-600"}`}
              >
                {label}
              </button>
            ))}
          </div>

          {error && <p role="alert" className="mb-3 text-red-700 dark:text-red-300">{error}</p>}
          {loading && leads.length === 0 ? (
            <p className="flex items-center gap-2 text-gray-600 dark:text-gray-300"><Loader2 className="animate-spin" size={16} aria-hidden /> Lädt …</p>
          ) : leads.length === 0 ? (
            <p className="text-gray-600 dark:text-gray-300">
              Noch keine Anfragen{filter ? " mit diesem Status" : ""}. Den öffentlichen Rechner schalten Sie unter „Online-Rechner“ frei.
            </p>
          ) : (
            <ul className="space-y-2">
              {leads.map((lead) => (
                <LeadCard
                  key={lead.id}
                  lead={lead}
                  open={openId === lead.id}
                  onToggle={() => setOpenId((id) => (id === lead.id ? null : lead.id))}
                  onChanged={(l) => {
                    setLeads((all) => all.map((x) => (x.id === l.id ? l : x)));
                    // Zähler lokal nachführen – ein Neuladen würde offene Karten und Eingaben verwerfen.
                    if (l.status !== lead.status) {
                      setCounts((c) => ({ ...c, [lead.status]: Math.max(0, (c[lead.status] ?? 0) - 1), [l.status]: (c[l.status] ?? 0) + 1 }));
                    }
                  }}
                  onDelete={() => setDeleteId(lead.id)}
                />
              ))}
            </ul>
          )}
        </div>
        <ConfirmDialog
          open={deleteId !== null}
          onOpenChange={(o) => !o && setDeleteId(null)}
          title="Anfrage löschen?"
          description="Die Anfrage und ihre Angebote werden endgültig gelöscht."
          confirmLabel="Löschen"
          onConfirm={remove}
        />
      </main>
    </TenantProvider>
  );
}
