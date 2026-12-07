/** Money display for the ladder page. */

/** 99532.07 → "$99,532.07"; compact: 25000 → "$25k", 1500000 → "$1.5M". */
export function formatMoney(v: number, compact = false): string {
  if (!Number.isFinite(v)) return "—";
  const sign = v < 0 ? "−" : "";
  const a = Math.abs(v);
  if (compact) {
    if (a >= 1e6) return `${sign}$${+(a / 1e6).toFixed(2)}M`;
    if (a >= 1e3) return `${sign}$${+(a / 1e3).toFixed(1)}k`;
    return `${sign}$${a.toFixed(0)}`;
  }
  return `${sign}$${a.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
