// Display helpers for the page.

/** "2025-05-01" → "1 May 2025". */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

const minus = (s: string) => s.replace("-", "−");

/** Dollars and cents: "$2,445.58". */
export const usd = (x: number): string =>
  minus(x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }));

/** A fraction as a percentage: −0.0754 → "−7.54%". */
export const pct = (x: number, digits = 2): string => minus(`${(x * 100).toFixed(digits)}%`);

/** A factor to six decimals. */
export const factor = (x: number): string => x.toFixed(6);
