"use client";

import { Suspense, useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, LogIn } from "lucide-react";
import Link from "next/link";
import { BrandLogo } from "@/components/BrandLogo";

const ERROR_MESSAGES: Record<string, string> = {
  CredentialsSignin: "Benutzername oder Passwort ist falsch.",
  SessionRequired: "Bitte melde dich an.",
};
/** Muss zu TWO_FACTOR_REQUIRED in src/lib/auth.ts passen */
const TWO_FACTOR_REQUIRED = "2FA_REQUIRED";

function messageFor(error: string | null | undefined): string | null {
  if (!error) return null;
  const passthrough = ["Zu viele", "Dieser Zugang ist deaktiviert", "Der Bestätigungscode"];
  return ERROR_MESSAGES[error] ?? (passthrough.some((p) => error.startsWith(p)) ? error : "Anmeldung fehlgeschlagen.");
}

/** Nur Weiterleitungen innerhalb der App zulassen. */
function safeCallbackUrl(raw: string | null): string {
  if (!raw) return "/";
  try {
    const url = new URL(raw, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search : "/";
  } catch {
    return "/";
  }
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(messageFor(params.get("error")));
  const notice = params.get("passwort") === "gesetzt" ? "Passwort gespeichert. Bitte jetzt anmelden." : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await signIn("credentials", { username, password, code: needsCode ? code : "", redirect: false });
    if (res?.ok && !res.error) {
      router.replace(safeCallbackUrl(params.get("callbackUrl")));
      router.refresh();
      return;
    }
    if (res?.error === TWO_FACTOR_REQUIRED) {
      setNeedsCode(true);
      setLoading(false);
      return;
    }
    setError(messageFor(res?.error) ?? "Anmeldung fehlgeschlagen.");
    setLoading(false);
  };

  const inputClass =
    "w-full px-4 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-emerald-500";

  // method="post": falls vor dem Laden abgeschickt, landen Zugangsdaten nie in der URL
  return (
    <form method="post" onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label htmlFor="username" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Benutzername oder E-Mail
        </label>
        <input
          id="username"
          name="username"
          autoComplete="username"
          autoFocus
          required
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
          Passwort
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
        />
      </div>

      {needsCode && (
        <div>
          <label htmlFor="code" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
            Bestätigungscode
          </label>
          <input
            id="code"
            name="code"
            autoComplete="one-time-code"
            inputMode="text"
            autoFocus
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-describedby="code-hint"
            className={inputClass}
          />
          <p id="code-hint" className="mt-1 text-xs text-gray-500 dark:text-gray-400">
            6-stelliger Code aus der Authenticator-App – oder ein Wiederherstellungscode.
          </p>
        </div>
      )}

      {notice && !error && (
        <p role="status" className="text-sm p-3 rounded-lg bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300">
          {notice}
        </p>
      )}

      {error && (
        <p role="alert" className="text-sm p-3 rounded-lg bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-60 transition-colors"
      >
        {loading ? <Loader2 size={18} className="animate-spin" /> : <LogIn size={18} />}
        {needsCode ? "Bestätigen" : "Anmelden"}
      </button>
      <p className="text-center text-sm">
        <Link href="/passwort-vergessen" className="text-gray-600 dark:text-gray-400 hover:underline">
          Passwort vergessen?
        </Link>
      </p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
      <div className="w-full max-w-sm">
        <div className="flex justify-center mb-8">
          <BrandLogo className="h-16 w-auto" />
        </div>
        <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-2xl shadow-sm p-6">
          <h1 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Anmelden</h1>
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
        <nav className="mt-6 flex justify-center gap-4 text-xs text-gray-500 dark:text-gray-400">
          <Link href="/impressum" className="hover:underline">Impressum</Link>
          <Link href="/datenschutz" className="hover:underline">Datenschutz</Link>
        </nav>
      </div>
    </main>
  );
}
