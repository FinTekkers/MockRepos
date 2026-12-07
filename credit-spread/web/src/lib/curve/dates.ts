/**
 * MockRepos credit-spread: copied from yield-curve/web/src/lib/curve/ unchanged.
 *
 * Calendar helpers on ISO dates ("YYYY-MM-DD"), all in UTC. No holiday
 * calendar: the starter settles on the price date itself (see bond.ts).
 *
 * Extend here: a SIFMA holiday calendar and T+1 settlement.
 */

const DAY_MS = 86_400_000;

const parse = (iso: string) => {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (Number.isNaN(ms)) throw new Error(`Not a date: ${iso}`);
  return ms;
};
const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Actual days from `a` to `b` (negative if b is earlier). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parse(b) - parse(a)) / DAY_MS);
}

export function addDays(iso: string, days: number): string {
  return fmt(parse(iso) + days * DAY_MS);
}

function lastDayOfMonth(year: number, month0: number): number {
  return new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
}

export function isMonthEnd(iso: string): boolean {
  const d = new Date(parse(iso));
  return d.getUTCDate() === lastDayOfMonth(d.getUTCFullYear(), d.getUTCMonth());
}

/**
 * `iso` moved by `months`. The day is clamped to the target month's
 * length (31 Aug − 6 months = 28 or 29 Feb). With `endOfMonth`, the result
 * is always the target month's last day (28 Feb + 6 months = 31 Aug), the
 * Treasury rule for securities maturing on a month end.
 */
export function addMonths(iso: string, months: number, endOfMonth = false): string {
  const d = new Date(parse(iso));
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const month0 = total - year * 12;
  const last = lastDayOfMonth(year, month0);
  const day = endOfMonth ? last : Math.min(d.getUTCDate(), last);
  return fmt(Date.UTC(year, month0, day));
}

/** Years from `a` to `b` on the curve's time axis: actual days / 365. */
export function yearsBetween(a: string, b: string): number {
  return daysBetween(a, b) / 365;
}
