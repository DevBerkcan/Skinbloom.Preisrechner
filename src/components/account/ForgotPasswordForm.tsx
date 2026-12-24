"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { authButtonClass, authInputClass } from "./authStyles";

export default function ForgotPasswordForm() {
  const [login, setLogin] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const res = await fetch("/api/password/forgot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ login }) });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    setResult(res.ok ? { ok: true, text: body.message } : { ok: false, text: body.error || "Anfrage fehlgeschlagen" });
  };

  return (
    <form method="post" onSubmit={submit} className="space-y-4">
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Wir schicken einen Link an die hinterlegte E-Mail-Adresse. Ohne hinterlegte Adresse hilft der Inhaber bzw. Gentle Calc weiter.
      </p>
      <div>
        <label htmlFor="login" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Benutzername oder E-Mail
        </label>
        <input id="login" name="login" autoComplete="username" required autoFocus value={login} onChange={(e) => setLogin(e.target.value)} className={authInputClass} />
      </div>
      <div aria-live="polite">
        {result && (
          <p role={result.ok ? "status" : "alert"} className={`text-sm p-3 rounded-lg ${result.ok ? "bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300" : "bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300"}`}>
            {result.text}
          </p>
        )}
      </div>
      <button type="submit" disabled={busy} className={authButtonClass}>
        {busy && <Loader2 size={18} className="animate-spin" aria-hidden />} Link anfordern
      </button>
    </form>
  );
}
