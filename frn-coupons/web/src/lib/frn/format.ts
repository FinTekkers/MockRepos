/** Display helpers for the page. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "2026-10-31" → "31 Oct 2026"; with `weekday`, "Sat 31 Oct 2026". */
export function dateLabel(iso: string | null | undefined, weekday = false): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T00:00:00Z`);
  const s = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return weekday ? `${DAYS[d.getUTCDay()]} ${s}` : s;
}

/** A decimal rate as percent: 0.041234567 → "4.1234567%" (7 dp = the 9-dp
 * decimal the rules round to). */
export const pct = (x: number, dp = 7) => `${(x * 100).toFixed(dp)}%`;

/** Basis points: 0.00159 → "15.9 bp". */
export const bp = (x: number) => `${Number((x * 10_000).toFixed(2))} bp`;

/** Interest per $100 of face from per-unit interest, 6 dp. */
export const per100 = (perUnit: number) => (perUnit * 100).toFixed(6);

/** A USD amount with cents. */
export const usd = (x: number) =>
  new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x);
