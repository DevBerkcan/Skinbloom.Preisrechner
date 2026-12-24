/**
 * Webhook-Schnittstelle (z. B. für Buchungssysteme).
 * - nur https, keine internen Adressen (Schutz vor SSRF) – geprüft beim Speichern und vor jedem Versand
 * - Signatur: X-GentleCalc-Signature: sha256=HMAC(secret, `${timestamp}.${body}`)
 * - keine Weiterleitungen, 5 s Zeitlimit, ein Versuch; jede Zustellung wird protokolliert (ohne Inhalt)
 */
import { createHmac, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import prisma from "@/lib/prisma";
import { featureError } from "@/lib/plans";

export const WEBHOOK_EVENTS = ["lead.created", "lead.status_changed", "offer.accepted", "ping"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export const WEBHOOK_TIMEOUT_MS = 5000;

export const newWebhookSecret = () => `whsec_${randomBytes(24).toString("hex")}`;

/** IPv4/IPv6-Adressen aus privaten, lokalen oder reservierten Netzen. */
export function isPrivateAddress(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateAddress(mapped[1]);
  if (isIP(v) === 4) {
    const [a, b] = v.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19))
    );
  }
  if (isIP(v) === 6) {
    return v === "::" || v === "::1" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v) || v.startsWith("64:ff9b:");
  }
  return true; // keine IP → nicht als Adresse zulassen
}

/** Prüft die URL ohne Netzwerkzugriff. Liefert die normalisierte URL oder einen Fehler. */
export function validateWebhookUrl(input: unknown): { ok: true; url: string | null } | { ok: false; error: string } {
  if (input === null || input === undefined || (typeof input === "string" && !input.trim())) return { ok: true, url: null };
  if (typeof input !== "string" || input.length > 500) return { ok: false, error: "Webhook-URL ungültig" };
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, error: "Webhook-URL ungültig" };
  }
  if (url.protocol !== "https:") return { ok: false, error: "Webhook-URL muss mit https:// beginnen" };
  if (url.username || url.password) return { ok: false, error: "Zugangsdaten gehören nicht in die URL" };
  const host = url.hostname.toLowerCase();
  if (isIP(host.replace(/^\[|\]$/g, "")) ? isPrivateAddress(host) : !/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host) || /\.(local|internal|localhost)$/.test(host)) {
    return { ok: false, error: "Webhook-URL zeigt auf eine interne Adresse" };
  }
  return { ok: true, url: url.toString() };
}

export function signPayload(secret: string, timestamp: string, body: string): string {
  return `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;
}

type Resolver = (host: string) => Promise<string[]>;
const defaultResolver: Resolver = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

export interface DeliveryResult {
  ok: boolean;
  statusCode?: number;
  error?: string;
}

/**
 * Sendet ein Ereignis an den Webhook des Mandanten (falls eingerichtet) und protokolliert das Ergebnis.
 * Wirft nie – ein ausgefallenes Fremdsystem darf Anfragen nicht blockieren.
 */
export async function deliverWebhook(
  tenant: { id: string; slug: string; webhookUrl: string | null; webhookSecret: string | null; plan?: string; isDemo?: boolean },
  event: WebhookEvent,
  data: Record<string, unknown>,
  opts: { resolve?: Resolver; now?: Date } = {}
): Promise<DeliveryResult | null> {
  if (!tenant.webhookUrl || !tenant.webhookSecret) return null;
  // Tarif ohne Webhooks (z. B. nach einem Wechsel): nichts senden
  if (tenant.plan !== undefined && featureError({ plan: tenant.plan, isDemo: tenant.isDemo ?? false }, "webhook")) return null;
  const started = Date.now();
  let result: DeliveryResult;
  try {
    const checked = validateWebhookUrl(tenant.webhookUrl);
    if (!checked.ok || !checked.url) throw new Error(checked.ok ? "Keine URL" : checked.error);
    const url = new URL(checked.url);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = isIP(host) ? [host] : await (opts.resolve ?? defaultResolver)(host);
    if (addresses.length === 0 || addresses.some(isPrivateAddress)) throw new Error("Ziel ist eine interne Adresse");

    const timestamp = String(Math.floor((opts.now ?? new Date()).getTime() / 1000));
    const body = JSON.stringify({
      id: randomBytes(12).toString("hex"),
      event,
      createdAt: (opts.now ?? new Date()).toISOString(),
      tenant: { slug: tenant.slug },
      data,
    });
    const response = await fetch(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
      headers: {
        "content-type": "application/json",
        "user-agent": "GentleCalc-Webhook/1",
        "x-gentlecalc-event": event,
        "x-gentlecalc-timestamp": timestamp,
        "x-gentlecalc-signature": signPayload(tenant.webhookSecret, timestamp, body),
      },
      body,
    });
    result = response.ok
      ? { ok: true, statusCode: response.status }
      : { ok: false, statusCode: response.status, error: `HTTP ${response.status}` };
  } catch (error) {
    result = { ok: false, error: (error instanceof Error ? error.message : String(error)).slice(0, 200) };
  }
  try {
    await prisma.webhookDelivery.create({
      data: {
        tenantId: tenant.id,
        event,
        ok: result.ok,
        statusCode: result.statusCode ?? null,
        error: result.error ?? null,
        durationMs: Date.now() - started,
      },
    });
  } catch (error) {
    console.error("Webhook-Protokoll fehlgeschlagen:", error);
  }
  return result;
}
