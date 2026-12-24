import { NextRequest, NextResponse } from "next/server";
import { setPasswordWithToken } from "@/lib/accounts";
import { clientIp, hit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/** Passwort über Einladungs- oder Reset-Link setzen: { token, password } */
export async function POST(request: NextRequest) {
  const limit = await hit("pw-set-ip", clientIp(request.headers), 20, 3600);
  if (!limit.ok) {
    return NextResponse.json({ error: "Zu viele Versuche. Bitte später erneut versuchen." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } });
  }
  const body = (await request.json().catch(() => null)) as { token?: unknown; password?: unknown } | null;
  if (typeof body?.token !== "string") return NextResponse.json({ error: "Link ungültig" }, { status: 400 });
  const result = await setPasswordWithToken(body.token, body.password as string);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ success: true, username: result.username });
}
