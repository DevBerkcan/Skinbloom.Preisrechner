"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { ArrowLeft, Copy, Loader2, ShieldCheck } from "lucide-react";

interface Status {
  enabled: boolean;
  enabledAt: string | null;
  recoveryCodesLeft: number;
}

const box = "rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-4 space-y-3";
const input = "rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2";
const primary = "flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 font-semibold text-white disabled:opacity-60";
const secondary = "rounded-lg border border-gray-300 dark:border-gray-600 px-4 py-2 font-medium disabled:opacity-60";

/** Schlüssel in Vierergruppen – leichter abzutippen */
const grouped = (secret: string) => secret.replace(/(.{4})/g, "$1 ").trim();

export default function TwoFactorSetup({ username, pending }: { username: string; pending: boolean }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [setup, setSetup] = useState<{ secret: string; uri: string; qr?: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    const res = await fetch("/api/account/two-factor");
    if (res.ok) setStatus(await res.json());
  };
  useEffect(() => {
    load();
  }, []);

  const post = async (json: Record<string, unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/account/two-factor", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(json) });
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

  if (!status) return <main className="p-6"><Loader2 className="animate-spin" aria-label="Lädt" /></main>;

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-950 p-4 md:p-6">
      <div className="mx-auto max-w-2xl space-y-4">
        <div className="flex flex-wrap items-center gap-4">
          {!pending && (
            <Link href="/admin/tenants" className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline">
              <ArrowLeft size={18} aria-hidden /> Mandanten
            </Link>
          )}
          <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Zwei-Faktor-Anmeldung</h1>
        </div>
        <div aria-live="polite">
          {message && <p role={message.ok ? "status" : "alert"} className={message.ok ? "text-green-700 dark:text-green-300" : "text-red-700 dark:text-red-300"}>{message.text}</p>}
        </div>

        {codes && (
          <section className={`${box} border-amber-300`} aria-labelledby="sec-codes">
            <h2 id="sec-codes" className="text-lg font-semibold">Wiederherstellungscodes</h2>
            <p className="text-sm">
              Diese Codes werden nur jetzt angezeigt. Bitte sicher aufbewahren (z. B. im Passwort-Manager). Jeder Code funktioniert einmal, falls das Telefon fehlt.
            </p>
            <ul data-testid="recovery-codes" className="grid grid-cols-2 gap-1 font-mono text-sm">
              {codes.map((c) => <li key={c}>{c}</li>)}
            </ul>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={secondary} onClick={() => navigator.clipboard.writeText(codes.join("\n"))}>
                <Copy size={14} className="inline mr-1" aria-hidden /> Kopieren
              </button>
              <Link href="/admin/tenants" className={primary} onClick={() => setCodes(null)}>
                Gespeichert – weiter
              </Link>
            </div>
          </section>
        )}

        {!status.enabled && !codes && (
          <section className={box} aria-labelledby="sec-setup">
            <h2 id="sec-setup" className="text-lg font-semibold">Einrichten</h2>
            <p className="text-sm text-gray-700 dark:text-gray-300">
              {pending ? "Für Superadmins ist die Zwei-Faktor-Anmeldung Pflicht. Bis sie eingerichtet ist, ist die Verwaltung gesperrt." : ""} Sie brauchen eine
              Authenticator-App (z. B. Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden).
            </p>
            {!setup ? (
              <button type="button" disabled={busy} className={primary} onClick={async () => { const b = await post({ action: "start" }); if (b) setSetup(b); }}>
                <ShieldCheck size={16} aria-hidden /> Einrichtung starten
              </button>
            ) : (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const b = await post({ action: "confirm", code });
                  if (b) {
                    setCodes(b.recoveryCodes);
                    setCode("");
                    await load();
                  }
                }}
              >
                <ol className="list-decimal pl-5 space-y-2 text-sm">
                  <li>
                    {setup.qr && (
                      <>
                        In der Authenticator-App „Konto hinzufügen“ wählen und diesen Code scannen:
                        {/* eslint-disable-next-line @next/next/no-img-element -- data-URL, keine Bildoptimierung nötig */}
                        <img data-testid="totp-qr" src={setup.qr} alt={`QR-Code für die Zwei-Faktor-Anmeldung von ${username}`} width={192} height={192} className="mt-2 mb-3 block rounded bg-white p-1" />
                        Ohne Kamera: „Schlüssel eingeben“ wählen.{" "}
                      </>
                    )}
                    {!setup.qr && <>In der App „Konto hinzufügen“ → „Schlüssel eingeben“ wählen. </>}
                    Konto: <strong>{username}</strong>, Schlüssel:
                    <code data-testid="totp-secret" className="mt-1 block rounded bg-gray-100 dark:bg-gray-800 px-2 py-2 font-mono text-base tracking-wider break-all">{grouped(setup.secret)}</code>
                    Auf dem Telefon geht auch dieser <a href={setup.uri} className="underline">Link zur App</a>.
                  </li>
                  <li>Den 6-stelligen Code aus der App hier eingeben:</li>
                </ol>
                <label className="block">
                  <span className="sr-only">Bestätigungscode</span>
                  <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required className={`${input} w-40 font-mono text-lg`} />
                </label>
                <button type="submit" disabled={busy} className={primary}>Bestätigen und aktivieren</button>
              </form>
            )}
          </section>
        )}

        {status.enabled && !codes && (
          <section className={box} aria-labelledby="sec-active">
            <h2 id="sec-active" className="text-lg font-semibold flex items-center gap-2">
              <ShieldCheck size={18} className="text-green-600" aria-hidden /> Aktiv
            </h2>
            <p className="text-sm">
              Seit {status.enabledAt ? new Date(status.enabledAt).toLocaleDateString("de-DE") : "–"} · {status.recoveryCodesLeft} Wiederherstellungscodes übrig
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                <span className="block text-sm font-medium">Passwort</span>
                <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${input} w-full`} />
              </label>
              <label>
                <span className="block text-sm font-medium">Aktueller Code</span>
                <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" className={`${input} w-full font-mono`} />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                className={secondary}
                onClick={async () => {
                  const b = await post({ action: "recovery-codes", password, code });
                  if (b) {
                    setCodes(b.recoveryCodes);
                    setPassword("");
                    setCode("");
                    await load();
                  }
                }}
              >
                Neue Wiederherstellungscodes
              </button>
              <button
                type="button"
                disabled={busy}
                className={secondary}
                onClick={async () => {
                  if (!confirm("Neues Gerät einrichten? Sie werden abgemeldet und richten die Zwei-Faktor-Anmeldung nach dem Login neu ein.")) return;
                  const b = await post({ action: "reset", password, code });
                  if (b) await signOut({ callbackUrl: "/login" });
                }}
              >
                Neues Gerät einrichten
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
