import { NextRequest, NextResponse } from "next/server";
import { FORGOT_RESPONSE, requestPasswordReset } from "@/lib/accounts";
import { clientIp, hitAll } from "@/lib/rateLimit";
import { defer } from "@/lib/defer";

export const dynamic = "force-dynamic";

/** Passwort-Reset anfordern: { login } (Benutzername oder E-Mail). Antwort immer gleich. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { login?: unknown } | null;
  const login = typeof body?.login === "string" ? body.login.trim() : "";
  if (!login) return NextResponse.json({ error: "Bitte Benutzername oder E-Mail-Adresse angeben" }, { status: 400 });
  const limit = await hitAll([
    ["pw-forgot-ip", clientIp(request.headers), 10, 3600],
    ["pw-forgot-login", login.toLowerCase(), 3, 3600],
  ]);
  if (!limit.ok) {
    return NextResponse.json({ error: "Zu viele Anfragen. Bitte später erneut versuchen." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } });
  }
  // Nach der Antwort: gleiche Antwortzeit, ob es den Zugang gibt oder nicht
  await defer(() => requestPasswordReset(login, request.nextUrl.origin));
  return NextResponse.json({ message: FORGOT_RESPONSE });
}
