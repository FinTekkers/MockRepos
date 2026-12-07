/** Display helpers for the page. */

const usd = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Whole USD with thousands separators and a sign for changes. */
export function formatUsd(x: number, signed = false): string {
  const r = Math.round(x);
  const s = usd.format(Math.abs(r));
  if (r === 0) return "0";
  return r < 0 ? `−${s}` : signed ? `+${s}` : s;
}

/** A local amount: 0 decimals for JPY, else 2. */
export function formatLocal(x: number, currency: string): string {
  const d = currency === "JPY" ? 0 : 2;
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(x);
}

export function formatPct(x: number): string {
  const s = x.toFixed(2);
  return x > 0 ? `+${s}%` : s === "-0.00" ? "0.00%" : `${s}%`;
}

/** USD per unit: enough digits for JPY (0.0063…) as well as GBP (1.33…). */
export function formatUsdPerUnit(x: number): string {
  return x < 0.1 ? x.toFixed(7) : x.toFixed(5);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-09" → "9 Oct 2026". */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
