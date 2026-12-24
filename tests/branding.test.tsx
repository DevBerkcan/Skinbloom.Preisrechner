/**
 * Phase 1.2: Mandanten ohne eigenes Logo zeigen ihren Namen als Schriftzug,
 * nie das Logo oder die Marke eines anderen Mandanten.
 */
import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: null }), signOut: vi.fn() }));

import Navbar from "@/components/Navbar";
import { TenantLogo } from "@/components/TenantLogo";
import { ThemeProvider } from "@/components/ThemeProvider";
import type { TenantConfig } from "@/components/homepage";

const tenant = (overrides: Partial<TenantConfig> = {}): TenantConfig => ({
  id: "t1",
  slug: "the-beauty-lounge",
  name: "The Beauty Lounge",
  logoUrl: null,
  mainColor: "#123456",
  secondaryColor: "#654321",
  contactEmail: null,
  contactPhone: null,
  website: null,
  ...overrides,
});

describe("TenantLogo", () => {
  it("ohne Logo: Name als Schriftzug in der Hauptfarbe, kein Bild", () => {
    const html = renderToStaticMarkup(<TenantLogo name="BodyBeauty · Interne Demo" logoUrl={null} />);
    expect(html).toContain("BodyBeauty · Interne Demo");
    expect(html).toContain("text-main-color");
    expect(html).not.toContain("<img");
  });

  it("mit Logo: genau dieses Logo", () => {
    const html = renderToStaticMarkup(<TenantLogo name="ALANUR" logoUrl="data:image/png;base64,AAAA" />);
    expect(html).toMatch(/<img[^>]+src="data:image\/png;base64,AAAA"/);
    expect(html).toContain('alt="ALANUR"');
  });
});

describe("Navbar", () => {
  it("Mandant ohne Logo zeigt seinen Namen und kein fremdes Logo", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <Navbar tenant={tenant()} />
      </ThemeProvider>
    );
    expect(html).toContain("The Beauty Lounge");
    expect(html).not.toMatch(/Nazar|skinbloom/i);
    expect(html).not.toContain("/assets/");
  });
});

describe("Kein Mandanten-Asset als Standard im Code", () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(tsx?|css)$/.test(entry)) files.push(full);
    }
  };
  walk(path.resolve(__dirname, "../src"));
  files.push(path.resolve(__dirname, "../tailwind.config.ts"));

  // Marken/Assets einzelner Mandanten, die früher als Fallback dienten.
  const forbidden = [/Nazar-Logo/i, /#c49994/i];

  it.each(forbidden.map((re) => [re.source, re] as const))("kein Treffer für %s", (_name, re) => {
    const hits = files.filter((f) => re.test(readFileSync(f, "utf8"))).map((f) => path.relative(process.cwd(), f));
    expect(hits).toEqual([]);
  });
});
