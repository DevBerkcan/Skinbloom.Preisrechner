import { NextResponse, type NextRequest } from "next/server";
import prisma from "@/lib/prisma";
import { buildCsp } from "@/lib/csp";
import { frameAncestors } from "@/lib/embed";

/**
 * Widget-Einbettung nur auf freigegebenen Domains: frame-ancestors je Mandant.
 * Unbekannter, inaktiver oder nicht freigeschalteter Mandant → 'none' (Seite zeigt dann 404).
 */
export async function middleware(request: NextRequest) {
  const slug = decodeURIComponent(request.nextUrl.pathname.split("/")[2] ?? "");
  let ancestors = "'none'";
  if (/^[a-z0-9-]{1,64}$/.test(slug)) {
    const tenant = await prisma.tenant.findFirst({
      where: { slug, isActive: true, publicEnabled: true },
      select: { embedOrigins: true },
    });
    if (tenant) ancestors = frameAncestors(tenant.embedOrigins);
  }
  const response = NextResponse.next();
  response.headers.set("Content-Security-Policy", buildCsp(process.env.NODE_ENV !== "production", ancestors));
  return response;
}

export const config = {
  matcher: "/embed/:path*",
  runtime: "nodejs",
};
