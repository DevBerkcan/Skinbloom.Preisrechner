/**
 * Rate-Limits über die Datenbank (keine zusätzliche Infrastruktur nötig).
 * Fester Zeitfenster-Zähler, atomar per INSERT … ON CONFLICT.
 * Schlüssel werden gehasht, damit keine IP- oder E-Mail-Adressen im Klartext liegen.
 */
import { createHash } from "node:crypto";
import prisma from "@/lib/prisma";

export interface LimitResult {
  ok: boolean;
  count: number;
  retryAfterSec: number;
}

export function hashKey(...parts: string[]): string {
  return createHash("sha256")
    .update(`${process.env.NEXTAUTH_SECRET ?? ""}|${parts.join("|")}`)
    .digest("hex")
    .slice(0, 40);
}

/** Zählt einen Versuch für `key` und prüft ihn gegen `limit` pro `windowSec`. */
export async function hit(scope: string, key: string, limit: number, windowSec: number, now = new Date()): Promise<LimitResult> {
  const id = `${scope}:${hashKey(scope, key)}`;
  const windowStartMin = new Date(now.getTime() - windowSec * 1000);
  const rows = await prisma.$queryRaw<{ count: number; windowStart: Date }[]>`
    INSERT INTO "RateLimit" ("key", "count", "windowStart") VALUES (${id}, 1, ${now})
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."windowStart" <= ${windowStartMin} THEN 1 ELSE "RateLimit"."count" + 1 END,
      "windowStart" = CASE WHEN "RateLimit"."windowStart" <= ${windowStartMin} THEN ${now} ELSE "RateLimit"."windowStart" END
    RETURNING "count", "windowStart"`;
  const { count, windowStart } = rows[0];
  const retryAfterSec = Math.max(1, Math.ceil((windowStart.getTime() + windowSec * 1000 - now.getTime()) / 1000));
  return { ok: count <= limit, count, retryAfterSec };
}

/** Mehrere Limits; das erste überschrittene gewinnt. */
export async function hitAll(checks: [scope: string, key: string, limit: number, windowSec: number][]): Promise<LimitResult> {
  let last: LimitResult = { ok: true, count: 0, retryAfterSec: 0 };
  for (const [scope, key, limit, windowSec] of checks) {
    last = await hit(scope, key, limit, windowSec);
    if (!last.ok) return last;
  }
  return last;
}

/**
 * Client-IP. Auf Vercel setzt die Plattform x-forwarded-for selbst (der erste Eintrag ist der Client),
 * ein vom Client mitgeschickter Wert wird dort überschrieben.
 */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}

/** Alte Zähler entfernen (vom Aufräum-Zeitplan aufgerufen). */
export async function purgeRateLimits(olderThanSec = 24 * 3600, now = new Date()) {
  const { count } = await prisma.rateLimit.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - olderThanSec * 1000) } } });
  return count;
}
