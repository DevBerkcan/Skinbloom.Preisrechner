"use client";
import { useEffect, useId, useState } from "react";
import { clampQuantity, formatQuantity, isValidQuantity, parseQuantityInput, type QuantityLimits } from "@/lib/quantity";

/**
 * Mengenfeld für "Menge × Einheit". Komma oder Punkt; beim Verlassen wird auf Rahmen und Raster
 * gerundet. Ungültige Zwischenstände werden nicht übernommen.
 */
export function QuantityInput({
  name,
  unit,
  limits,
  value,
  onChange,
}: {
  name: string;
  unit?: string;
  limits: QuantityLimits;
  value: number;
  onChange: (q: number) => void;
}) {
  const id = useId();
  const [text, setText] = useState(formatQuantity(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setText((t) => (parseQuantityInput(t) === value ? t : formatQuantity(value)));
  }, [value]);

  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm">
      <label htmlFor={id} className="text-gray-600 dark:text-gray-300">
        Menge<span className="sr-only"> für {name}</span>
      </label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        value={text}
        aria-invalid={invalid}
        aria-describedby={`${id}-hint`}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d.,]/g, "");
          setText(t);
          const q = parseQuantityInput(t);
          const ok = isValidQuantity(q, limits);
          setInvalid(!ok);
          if (ok) onChange(q);
        }}
        onBlur={() => {
          const q = parseQuantityInput(text);
          const next = clampQuantity(Number.isFinite(q) ? q : value, limits);
          setInvalid(false);
          setText(formatQuantity(next));
          if (next !== value) onChange(next);
        }}
        className={`w-24 rounded-lg border px-2 py-1 text-center text-gray-800 dark:bg-gray-800 dark:text-gray-100 ${
          invalid ? "border-red-500" : "border-gray-300 dark:border-gray-600"
        }`}
      />
      <span className="text-gray-600 dark:text-gray-300">{unit}</span>
      <span id={`${id}-hint`} className="text-xs text-gray-500 dark:text-gray-400">
        {formatQuantity(limits.min)}–{formatQuantity(limits.max)}
        {limits.step !== 1 ? `, Schritt ${formatQuantity(limits.step)}` : ""}
      </span>
    </span>
  );
}
