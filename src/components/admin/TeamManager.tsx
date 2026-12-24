"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Mail, Trash2, UserPlus, Copy } from "lucide-react";

interface Member {
  id: string;
  username: string;
  email: string | null;
  role: string;
  invitedAt: string | null;
  lastLoginAt: string | null;
}

interface TeamData {
  members: Member[];
  me: string;
  maxDiscountStaff: number | null;
  maxDiscountOwner: number | null;
  canEditOwnerLimit: boolean;
}

const ROLE_LABELS: Record<string, string> = { owner: "Inhaber", staff: "Mitarbeiter" };
const box = "rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-3";
const input = "rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2";
const dateTime = (iso: string) => new Date(iso).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
const limitText = (v: number | null) => (v === null ? "" : String(v).replace(".", ","));
const parseLimit = (text: string): number | null | undefined => {
  const t = text.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined;
};

export default function TeamManager({ slug }: { slug: string }) {
  const [data, setData] = useState<TeamData | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string; link?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"staff" | "owner">("staff");
  const [staffLimit, setStaffLimit] = useState("");
  const [ownerLimit, setOwnerLimit] = useState("");

  const load = async () => {
    const res = await fetch(`/api/tenants/${slug}/team`);
    const body = await res.json();
    if (!res.ok) return setMessage({ ok: false, text: body.error || "Laden fehlgeschlagen" });
    setData(body);
    setStaffLimit(limitText(body.maxDiscountStaff));
    setOwnerLimit(limitText(body.maxDiscountOwner));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

  const call = async (method: string, json?: unknown, query = "") => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/tenants/${slug}/team${query}`, {
        method,
        headers: { "content-type": "application/json" },
        body: json === undefined ? undefined : JSON.stringify(json),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ ok: false, text: body.error || "Aktion fehlgeschlagen" });
        return null;
      }
      await load();
      return body;
    } finally {
      setBusy(false);
    }
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = await call("POST", { email, role });
    if (!body) return;
    setEmail("");
    setMessage(
      body.mailSent
        ? { ok: true, text: `Einladung an ${body.member.email} verschickt.` }
        : { ok: true, text: "Zugang angelegt, aber die E-Mail konnte nicht verschickt werden. Bitte diesen Link persönlich weitergeben (7 Tage gültig):", link: body.link }
    );
  };

  const saveLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    const staff = parseLimit(staffLimit);
    const owner = parseLimit(ownerLimit);
    if (staff === undefined || owner === undefined) return setMessage({ ok: false, text: "Höchstrabatt: Zahl zwischen 0 und 100 oder leer" });
    setBusy(true);
    const res = await fetch(`/api/tenants/${slug}/team/settings`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data?.canEditOwnerLimit ? { maxDiscountStaff: staff, maxDiscountOwner: owner } : { maxDiscountStaff: staff }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    setMessage(res.ok ? { ok: true, text: "Höchstrabatte gespeichert." } : { ok: false, text: body.error || "Speichern fehlgeschlagen" });
    if (res.ok) load();
  };

  if (!data) {
    return (
      <main className="p-6">
        {message ? <p role="alert">{message.text}</p> : <Loader2 className="animate-spin" aria-label="Lädt" />}
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-950 p-4 md:p-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          <Link href={`/${slug}`} className="flex items-center gap-1 text-main-color hover:underline">
            <ArrowLeft size={18} aria-hidden /> Rechner
          </Link>
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Team</h1>
        </div>
        <div aria-live="polite">
          {message && (
            <div role={message.ok ? "status" : "alert"} className={message.ok ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-300"}>
              <p>{message.text}</p>
              {message.link && (
                <div className="mt-1 flex gap-2">
                  <code data-testid="invite-link" className="flex-1 min-w-0 overflow-x-auto whitespace-nowrap rounded bg-gray-100 dark:bg-gray-800 px-2 py-2 text-xs text-gray-800 dark:text-gray-100">{message.link}</code>
                  <button type="button" onClick={() => navigator.clipboard.writeText(message.link!)} className="flex items-center gap-1 rounded border border-gray-300 dark:border-gray-600 px-2 text-sm">
                    <Copy size={14} aria-hidden /> Kopieren
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <section className={box} aria-labelledby="sec-members">
          <h2 id="sec-members" className="text-lg font-semibold">Zugänge</h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Inhaber verwalten Preise, Einstellungen und Team. Mitarbeiter nutzen Rechner, Kunden und Anfragen.
          </p>
          <ul className="divide-y divide-gray-200 dark:divide-gray-700">
            {data.members.map((m) => (
              <li key={m.id} className="py-3 flex flex-wrap items-center gap-3" data-testid={`member-${m.username}`}>
                <div className="flex-1 min-w-[12rem]">
                  <p className="font-medium break-all">
                    {m.username} {m.id === data.me && <span className="text-xs text-gray-500">(Sie)</span>}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {m.invitedAt ? "Einladung offen" : m.lastLoginAt ? `Zuletzt angemeldet: ${dateTime(m.lastLoginAt)}` : "Noch nie angemeldet"}
                    {m.email && m.email !== m.username ? ` · ${m.email}` : ""}
                  </p>
                </div>
                <label className="text-sm">
                  <span className="sr-only">Rolle von {m.username}</span>
                  <select
                    value={m.role}
                    disabled={busy}
                    onChange={(e) => call("PATCH", { id: m.id, role: e.target.value })}
                    className={input}
                  >
                    <option value="owner">{ROLE_LABELS.owner}</option>
                    <option value="staff">{ROLE_LABELS.staff}</option>
                  </select>
                </label>
                {m.invitedAt && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      const body = await call("POST", { action: "resend", id: m.id });
                      if (body) setMessage(body.mailSent ? { ok: true, text: "Einladung erneut verschickt." } : { ok: true, text: "E-Mail nicht möglich – bitte diesen Link weitergeben:", link: body.link });
                    }}
                    className="flex items-center gap-1 rounded-lg border border-gray-300 dark:border-gray-600 px-3 py-2 text-sm"
                  >
                    <Mail size={14} aria-hidden /> Erneut senden
                  </button>
                )}
                {m.id !== data.me && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`${m.username} entfernen`}
                    onClick={() => {
                      if (confirm(`Zugang ${m.username} wirklich entfernen?`)) call("DELETE", undefined, `?id=${encodeURIComponent(m.id)}`);
                    }}
                    className="rounded-lg border border-red-300 text-red-700 dark:text-red-300 px-3 py-2"
                  >
                    <Trash2 size={16} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className={box} aria-labelledby="sec-invite">
          <h2 id="sec-invite" className="text-lg font-semibold">Einladen</h2>
          <form onSubmit={invite} className="flex flex-wrap items-end gap-3">
            <label className="flex-1 min-w-[14rem]">
              <span className="block text-sm font-medium">E-Mail-Adresse</span>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={`${input} w-full`} autoComplete="off" />
            </label>
            <label>
              <span className="block text-sm font-medium">Rolle</span>
              <select value={role} onChange={(e) => setRole(e.target.value as "staff" | "owner")} className={input}>
                <option value="staff">{ROLE_LABELS.staff}</option>
                <option value="owner">{ROLE_LABELS.owner}</option>
              </select>
            </label>
            <button type="submit" disabled={busy} className="flex items-center gap-2 rounded-lg bg-main-color px-4 py-2 font-semibold text-white disabled:opacity-60">
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <UserPlus size={16} aria-hidden />} Einladen
            </button>
          </form>
          <p className="text-xs text-gray-500 dark:text-gray-400">Die Person bekommt einen Link, über den sie ihr Passwort festlegt. Benutzername ist die E-Mail-Adresse.</p>
        </section>

        <section className={box} aria-labelledby="sec-discount">
          <h2 id="sec-discount" className="text-lg font-semibold">Höchstrabatt</h2>
          <form onSubmit={saveLimits} className="flex flex-wrap items-end gap-3">
            <label>
              <span className="block text-sm font-medium">Mitarbeiter (%)</span>
              <input inputMode="decimal" value={staffLimit} onChange={(e) => setStaffLimit(e.target.value)} placeholder="ohne Grenze" className={`${input} w-32`} />
            </label>
            <label>
              <span className="block text-sm font-medium">Inhaber (%)</span>
              <input
                inputMode="decimal"
                value={ownerLimit}
                onChange={(e) => setOwnerLimit(e.target.value)}
                placeholder="ohne Grenze"
                disabled={!data.canEditOwnerLimit}
                className={`${input} w-32 disabled:opacity-60`}
              />
            </label>
            <button type="submit" disabled={busy} className="rounded-lg border border-main-color px-4 py-2 text-main-color font-semibold">
              Speichern
            </button>
          </form>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Gilt für neue Angebote. Leer = bis 100 %. {data.canEditOwnerLimit ? "" : "Den Höchstrabatt für Inhaber legt Gentle Calc fest."}
          </p>
        </section>
      </div>
    </main>
  );
}
