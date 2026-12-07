/** Display helpers for the page (usd and typeLabel from risk-limits/). */

/** $1.23B / $456.7M / $12.3K / $950. */
export function usd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  const sign = n < 0 ? "−" : "";
  if (a >= 1e12) return `${sign}$${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}K`;
  return `${sign}$${a.toFixed(0)}`;
}

/** Whole dollars with separators: 1234567.8 → "$1,234,568". */
export function dollars(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

/** "TREASURY_NOTE" → "Treasury note". */
export function typeLabel(t: string): string {
  if (t === "TBILL") return "T-bill";
  if (t === "TIPS") return "TIPS";
  if (t === "TREASURY_FRN") return "FRN";
  const s = t.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-02" → "Feb 2027". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
