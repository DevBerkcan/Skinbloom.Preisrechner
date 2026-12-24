/**
 * Content-Security-Policy – gemeinsam für next.config.ts und die Middleware (Widget).
 * - 'unsafe-inline' bei Skripten: Next.js-Bootstrap und das Theme-Skript im <head> sind inline.
 *   Eine Nonce-Lösung bräuchte dynamisches Rendern jeder Seite.
 * - img-src https:: Mandanten-Logos dürfen per https-Adresse eingebunden werden.
 * - frame-ancestors: Standard 'none'; nur /embed/[slug] erlaubt die freigegebenen Domains des Mandanten.
 */
export function buildCsp(isDev: boolean, frameAncestors = "'none'"): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export const baseSecurityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];
