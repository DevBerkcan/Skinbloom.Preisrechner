/** Phase 1.6: Vorher-/Nachher-Galerie entfernt – feste Bilder und Wirkversprechen dürfen nicht zurückkommen. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? sourceFiles(p) : /\.(tsx?|css)$/.test(name) ? [p] : [];
  });
}

describe("Galerie entfernt", () => {
  it("keine Galerie-Pfade, Vorher/Nachher-Bilder oder Haarreduktions-Versprechen im Code", () => {
    const offenders = sourceFiles(join(__dirname, "..", "src")).filter((p) =>
      /\/gallery\/|BeforeAfter|Vorher\s*\/\s*Nachher|80-90\s*%|Haarreduktion/i.test(readFileSync(p, "utf8"))
    );
    expect(offenders).toEqual([]);
  });
});
