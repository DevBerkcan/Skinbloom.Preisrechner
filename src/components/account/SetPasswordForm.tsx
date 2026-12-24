"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { authButtonClass, authInputClass } from "./authStyles";

export default function SetPasswordForm({ token, username, minLength }: { token: string; username: string; minLength: number }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== repeat) return setError("Die Passwörter stimmen nicht überein.");
    setBusy(true);
    setError(null);
    const res = await fetch("/api/password/set", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token, password }) });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      router.replace("/login?passwort=gesetzt");
      return;
    }
    setBusy(false);
    setError(body.error || "Speichern fehlgeschlagen");
  };

  return (
    <form method="post" onSubmit={submit} className="space-y-4">
      {/* Benutzername für Passwort-Manager */}
      <input type="text" name="username" aria-label="Benutzername" autoComplete="username" value={username} readOnly hidden />
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Zugang: <strong className="break-all">{username}</strong>
      </p>
      <div>
        <label htmlFor="new-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Neues Passwort (mindestens {minLength} Zeichen)
        </label>
        <input id="new-password" type="password" autoComplete="new-password" required minLength={minLength} value={password} onChange={(e) => setPassword(e.target.value)} className={authInputClass} />
      </div>
      <div>
        <label htmlFor="repeat-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Passwort wiederholen
        </label>
        <input id="repeat-password" type="password" autoComplete="new-password" required minLength={minLength} value={repeat} onChange={(e) => setRepeat(e.target.value)} className={authInputClass} />
      </div>
      <div aria-live="polite">{error && <p role="alert" className="text-sm p-3 rounded-lg bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300">{error}</p>}</div>
      <button type="submit" disabled={busy} className={authButtonClass}>
        {busy && <Loader2 size={18} className="animate-spin" aria-hidden />} Passwort speichern
      </button>
    </form>
  );
}
