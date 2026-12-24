const euroFormatter = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });

/** 167.4 → "167,40 €" */
export function formatEuro(value: number): string {
  return euroFormatter.format(value);
}
