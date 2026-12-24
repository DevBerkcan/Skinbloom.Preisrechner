import { AlertTriangle, PackageCheck } from "lucide-react";
import type { Treatment } from "@/app/types/types";
import type { PackageAdvice } from "@/lib/pricing";
import { formatEuro } from "@/lib/format";

const names = (items: Treatment[]) => items.map((t) => t.name).join(", ");

/** Warnung bei doppelt gewählten Leistungen und Vorschlag, wenn ein Paket günstiger ist. */
export function PackageAdviceBanner({
  advice,
  onSwitch,
}: {
  advice: PackageAdvice[];
  onSwitch: (pkg: Treatment) => void;
}) {
  if (advice.length === 0) return null;

  return (
    <div className="space-y-2 mb-4" data-testid="package-advice">
      {advice.map((a) => {
        const overlap = a.kind === "overlap";
        return (
          <div
            key={`${a.kind}-${a.pkg.id}`}
            role={overlap ? "alert" : "status"}
            className={`flex flex-col sm:flex-row sm:items-center gap-3 justify-between rounded-lg border px-4 py-3 text-sm ${
              overlap
                ? "border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100 dark:border-amber-500/50"
                : "border-main-color/40 bg-main-color/5 text-gray-800 dark:text-gray-100"
            }`}
          >
            <p className="flex items-start gap-2">
              {overlap ? <AlertTriangle size={18} className="shrink-0 mt-0.5" /> : <PackageCheck size={18} className="shrink-0 mt-0.5 text-main-color" />}
              <span>
                {overlap ? (
                  <>
                    <strong>{names(a.duplicates)}</strong> {a.duplicates.length === 1 ? "ist" : "sind"} bereits in{" "}
                    <strong>„{a.pkg.name}“</strong> enthalten und würde{a.duplicates.length === 1 ? "" : "n"} doppelt berechnet.
                  </>
                ) : (
                  <>
                    Als Paket günstiger: <strong>„{a.pkg.name}“</strong> statt {names(a.replaces)} – spart{" "}
                    <strong>{formatEuro(a.savings)}</strong>.
                  </>
                )}
              </span>
            </p>
            <button
              type="button"
              onClick={() => onSwitch(a.pkg)}
              className="shrink-0 min-h-[40px] px-4 py-2 rounded-lg bg-main-color text-white font-medium hover:opacity-90"
            >
              {overlap ? "Doppelte entfernen" : "Zum Paket wechseln"}
            </button>
          </div>
        );
      })}
    </div>
  );
}
