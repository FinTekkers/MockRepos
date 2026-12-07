/** Display helpers for the page. */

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

/** Face amounts: 54,497,640,800 → "54.50B". */
export function face(n: number): string {
  return usd(n).replace("$", "");
}

export function years(n: number | null | undefined): string {
  return n === null || n === undefined || !Number.isFinite(n) ? "—" : `${n.toFixed(2)} yrs`;
}

export function pct(fraction: number): string {
  return Number.isFinite(fraction) ? `${(fraction * 100).toFixed(1)}%` : "—";
}

/** A limit's value or max in its own unit. */
export function limitValue(kind: string, n: number): string {
  if (kind === "CONCENTRATION") return `${n.toFixed(1)}%`;
  if (kind === "MODIFIED_DURATION") return years(n);
  return usd(n);
}

/** "TREASURY_NOTE" → "Treasury note". */
export function typeLabel(t: string): string {
  if (t === "TBILL") return "T-bill";
  const s = t.toLowerCase().replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}
