import type { NextConfig } from "next";
import { baseSecurityHeaders, buildCsp } from "./src/lib/csp";

const isDev = process.env.NODE_ENV !== "production";

export const securityHeaders = [
  { key: "Content-Security-Policy", value: buildCsp(isDev) },
  ...baseSecurityHeaders,
  { key: "X-Frame-Options", value: "DENY" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      // Alles außer dem Widget: nie einbettbar.
      { source: "/((?!embed/).*)", headers: securityHeaders },
      // Widget: Grund-Header hier; CSP mit frame-ancestors setzt die Middleware je Mandant.
      { source: "/embed/:path*", headers: baseSecurityHeaders },
      // Annahme-Links: kein Referrer (Token steht im Pfad), nicht indexieren.
      {
        source: "/a/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      // Passwort-Links: Token steht im Pfad
      {
        source: "/passwort/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "no-store" },
        ],
      },
      { source: "/widget.js", headers: [{ key: "Cache-Control", value: "public, max-age=3600" }] },
    ];
  },
};

export default nextConfig;
