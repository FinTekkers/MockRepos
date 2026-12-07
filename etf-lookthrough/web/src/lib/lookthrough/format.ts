// Display helpers for the page.

/** "2026-12-04" → "4 Dec 2026". */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

const minus = (s: string) => s.replace("-", "−");

/** Dollars, no cents: "$291,232". */
export const usd = (x: number): string =>
  minus(x.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }));

/** A fraction as a percentage: 0.08005 → "8.01%". */
export const pct = (x: number, digits = 2): string => minus(`${(x * 100).toFixed(digits)}%`);

/** Basis points with a sign: "+3.2 bp", "−0.4 bp". */
export const bp = (x: number): string => (x > 0 ? "+" : "") + minus(`${x.toFixed(1)} bp`);
