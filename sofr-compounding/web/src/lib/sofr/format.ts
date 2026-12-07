/** Display helpers. */

/** 0.0387225 → "3.87225%" (5 decimals, as the NY Fed publishes averages). */
export const formatPct = (rate: number | undefined, dp = 5) =>
  rate === undefined || !Number.isFinite(rate) ? "—" : `${(rate * 100).toFixed(dp)}%`;

/** 97882.007 → "97,882.01" */
export const formatMoney = (x: number) =>
  x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "2026-11-27" → "Fri 27 Nov 2026" */
export function dateLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
