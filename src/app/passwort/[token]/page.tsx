import type { Metadata } from "next";
import Link from "next/link";
import { AuthCard } from "@/components/account/AuthCard";
import SetPasswordForm from "@/components/account/SetPasswordForm";
import { findValidToken } from "@/lib/accounts";
import { MIN_PASSWORD_LENGTH } from "@/lib/password";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Passwort festlegen", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Einladung annehmen bzw. Passwort zurücksetzen – nur mit gültigem Link aus der E-Mail. */
export default async function SetPasswordPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const row = await findValidToken(token);
  if (!row) {
    return (
      <AuthCard title="Link ungültig">
        <p className="text-sm text-gray-700 dark:text-gray-300">
          Der Link ist abgelaufen oder wurde schon benutzt. <Link href="/passwort-vergessen" className="underline">Neuen Link anfordern</Link> – bei
          Einladungen bitte den Inhaber um eine neue Einladung bitten.
        </p>
      </AuthCard>
    );
  }
  return (
    <AuthCard title={row.kind === "invite" ? `Willkommen${row.admin.tenant ? ` bei ${row.admin.tenant.name}` : ""}` : "Neues Passwort"}>
      <SetPasswordForm token={token} username={row.admin.username} minLength={MIN_PASSWORD_LENGTH} />
    </AuthCard>
  );
}
