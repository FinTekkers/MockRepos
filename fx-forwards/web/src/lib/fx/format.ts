/** Display helpers for the page. */
import type { Currency } from "./types";

/** Decimals a rate is shown to: 3 for a JPY quote, else 5. */
export const rateDecimals = (quote: Currency) => (quote === "JPY" ? 3 : 5);

export function formatRate(rate: number | null | undefined, quote: Currency): string {
  return rate === null || rate === undefined ? "—" : rate.toFixed(rateDecimals(quote));
}

export function formatPoints(points: number | null | undefined): string {
  if (points === null || points === undefined) return "—";
  const s = points.toFixed(2);
  return points > 0 ? `+${s}` : s === "-0.00" ? "0.00" : s;
}

export function formatPct(rate: number | undefined): string {
  return rate === undefined ? "—" : `${(rate * 100).toFixed(2)}%`;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-13" → "Tue 13 Oct 2026". */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
