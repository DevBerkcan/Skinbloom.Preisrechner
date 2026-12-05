/* eslint-disable @next/next/no-img-element -- SVG, braucht keine Bildoptimierung */

/** Gentle-Calc-Logo; wechselt im Darkmode automatisch auf die helle Variante. */
export function BrandLogo({ className = "h-12 w-auto" }: { className?: string }) {
  return (
    <>
      <img
        src="/brand/gentle-calc.svg"
        alt="Gentle Calc by GentleGroup"
        className={`${className} dark:hidden`}
      />
      <img
        src="/brand/gentle-calc-dark.svg"
        alt="Gentle Calc by GentleGroup"
        className={`${className} hidden dark:block`}
      />
    </>
  );
}
