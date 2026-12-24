/**
 * Plausibilitätsprüfung der Preisliste. Liefert nur Hinweise – gespeichert wird trotzdem,
 * denn Preise korrigiert ausschließlich der Mandant selbst.
 */

export interface PriceRow {
  id: string;
  gender: string;
  serviceTypeId: string;
  name: string;
  priceArea5: number | null;
  priceArea3: number | null;
  priceSingle: number;
  isPackage?: boolean;
  sessions?: number;
  itemIds?: string[];
  /** Preisart; Staffel-Prüfungen nur bei "tiered" (Standard) */
  priceType?: string;
}

export interface PlausibilityWarning {
  serviceId: string;
  message: string;
}

/** Ab diesem Rabatt gegenüber Einzelkäufen gilt ein Paket als auffällig. */
export const HIGH_PACKAGE_DISCOUNT = 0.5;

const valid = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const euro = (v: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(v);
const pct = (v: number) => `${Math.round(v * 100)} %`;

/** Nicht als Paket markierte Einträge nach dem Muster "Name · 3er Paket". */
const NAMED_PACKAGE = /^(.*?)\s*·\s*(\d+)er\s+Pac?k(?:et|age)$/i;

function packageWarnings(pkg: PriceRow, referenceTotal: number, describe: string): string[] {
  if (!valid(referenceTotal) || !valid(pkg.priceSingle)) return [];
  if (pkg.priceSingle > referenceTotal) {
    return [`Paket (${euro(pkg.priceSingle)}) ist teurer als ${describe} (${euro(referenceTotal)})`];
  }
  const discount = 1 - pkg.priceSingle / referenceTotal;
  if (discount > HIGH_PACKAGE_DISCOUNT) {
    return [`Ungewöhnlich hoher Paketrabatt: ${pct(discount)} gegenüber ${describe} (${euro(referenceTotal)})`];
  }
  return [];
}

/** Beschriftung der Staffelstufen in Hinweisen (Standard wie bisher). */
export interface TierWarningLabels {
  tier3: string;
  tier5: string;
}
const LEGACY_LABELS: TierWarningLabels = { tier3: "ab 3 Arealen", tier5: "ab 5 Arealen" };

export function plausibilityWarnings(rows: PriceRow[], labels: TierWarningLabels = LEGACY_LABELS): PlausibilityWarning[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const warnings: PlausibilityWarning[] = [];
  const add = (serviceId: string, message: string) => warnings.push({ serviceId, message });

  for (const r of rows) {
    if (r.isPackage) {
      const items = (r.itemIds ?? []).map((id) => byId.get(id)).filter((x): x is PriceRow => Boolean(x));
      if (items.length > 0) {
        const sessions = r.sessions ?? 1;
        const total = items.reduce((sum, i) => sum + (valid(i.priceSingle) ? i.priceSingle : 0), 0) * sessions;
        const describe = sessions > 1 ? `${sessions} × Einzelpreis der enthaltenen Leistungen` : "die Einzelkäufe";
        packageWarnings(r, total, describe).forEach((m) => add(r.id, m));
      }
      continue;
    }

    // Staffelpreise dürfen nicht teurer als der Einzelpreis sein, ab 5 nicht teurer als ab 3
    const tiered = !r.priceType || r.priceType === "tiered";
    if (tiered && valid(r.priceArea3) && valid(r.priceSingle) && r.priceArea3 > r.priceSingle) {
      add(r.id, `Staffelpreis ${labels.tier3} (${euro(r.priceArea3)}) ist höher als der Einzelpreis (${euro(r.priceSingle)})`);
    }
    if (tiered && valid(r.priceArea5) && valid(r.priceSingle) && r.priceArea5 > r.priceSingle) {
      add(r.id, `Staffelpreis ${labels.tier5} (${euro(r.priceArea5)}) ist höher als der Einzelpreis (${euro(r.priceSingle)})`);
    }
    if (tiered && valid(r.priceArea5) && valid(r.priceArea3) && r.priceArea5 > r.priceArea3) {
      add(r.id, `Staffelpreis ${labels.tier5} (${euro(r.priceArea5)}) ist höher als ${labels.tier3} (${euro(r.priceArea3)})`);
    }

    // Noch nicht markierte Pakete am Namen erkennen ("Dekolleté · 3er Paket")
    const m = NAMED_PACKAGE.exec(r.name);
    if (m) {
      const baseName = m[1].trim();
      const sessions = parseInt(m[2], 10);
      const base = rows.find(
        (b) => b.id !== r.id && !b.isPackage && b.gender === r.gender && b.serviceTypeId === r.serviceTypeId && b.name.trim() === baseName
      );
      if (base && valid(base.priceSingle)) {
        packageWarnings(r, base.priceSingle * sessions, `${sessions} × „${base.name}“ einzeln`).forEach((msg) => add(r.id, msg));
      }
    }
  }
  return warnings;
}
