/**
 * Copied unchanged from trade-blotter/web/src/lib/blotter/calendar.ts.
 *
 * A US settlement calendar: weekends and the Federal Reserve's holidays
 * (Fedwire, where Treasuries settle; DTC closes on the same days). Dates are
 * ISO "YYYY-MM-DD" strings, handled as UTC calendar days so no time zone
 * can shift them.
 *
 * Simplifications (a starter, not a production calendar):
 * - One calendar for every product. Equities really follow DTC/NYSE (NYSE
 *   also closes on Good Friday, and stays open on Columbus and Veterans
 *   Day), and an FX spot date needs both currencies' calendars (EUR's
 *   TARGET2 as well as USD).
 * - Fed observance: a holiday on a Sunday moves to Monday; one on a
 *   Saturday is not moved (the Fed stays open the Friday before).
 * - No early closes, no one-off closures (national days of mourning).
 *
 * Extend here: per-product calendars, a second currency's holidays for FX.
 */

const DAY_MS = 86_400_000;

export const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
export const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** True for a real calendar day written YYYY-MM-DD. */
export function isIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toMs(s)) && fromMs(toMs(s)) === s;
}

export function addDays(iso: string, n: number): string {
  return fromMs(toMs(iso) + n * DAY_MS);
}

/** 0 Sunday … 6 Saturday. */
export const weekday = (iso: string) => new Date(toMs(iso)).getUTCDay();

const ymd = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/** The n-th (1-based) `dow` of a month; n = -1 for the last. */
function nthWeekday(y: number, m: number, dow: number, n: number): string {
  if (n > 0) {
    const first = weekday(ymd(y, m, 1));
    return ymd(y, m, 1 + ((dow - first + 7) % 7) + (n - 1) * 7);
  }
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = weekday(ymd(y, m, lastDay));
  return ymd(y, m, lastDay - ((last - dow + 7) % 7));
}

/** A fixed-date holiday as the Fed observes it: Sunday → Monday; Saturday → none. */
function observed(iso: string): string[] {
  const d = weekday(iso);
  if (d === 0) return [addDays(iso, 1)];
  if (d === 6) return [];
  return [iso];
}

/** The Federal Reserve's holidays in `year`, sorted. */
export function usHolidays(year: number): string[] {
  return [
    ...observed(ymd(year, 1, 1)), // New Year's Day
    nthWeekday(year, 1, 1, 3), // Martin Luther King Jr. Day: 3rd Monday of January
    nthWeekday(year, 2, 1, 3), // Washington's Birthday: 3rd Monday of February
    nthWeekday(year, 5, 1, -1), // Memorial Day: last Monday of May
    ...observed(ymd(year, 6, 19)), // Juneteenth
    ...observed(ymd(year, 7, 4)), // Independence Day
    nthWeekday(year, 9, 1, 1), // Labor Day: 1st Monday of September
    nthWeekday(year, 10, 1, 2), // Columbus Day: 2nd Monday of October
    ...observed(ymd(year, 11, 11)), // Veterans Day
    nthWeekday(year, 11, 4, 4), // Thanksgiving: 4th Thursday of November
    ...observed(ymd(year, 12, 25)), // Christmas Day
  ].sort();
}

const cache = new Map<number, Set<string>>();
function holidaySet(year: number): Set<string> {
  let s = cache.get(year);
  if (!s) {
    s = new Set(usHolidays(year));
    cache.set(year, s);
  }
  return s;
}

export function isHoliday(iso: string): boolean {
  return holidaySet(Number(iso.slice(0, 4))).has(iso);
}

export function isBusinessDay(iso: string): boolean {
  const d = weekday(iso);
  return d !== 0 && d !== 6 && !isHoliday(iso);
}

/** `n` business days after `iso` (n ≥ 0); n = 0 rolls a non-business day forward. */
export function addBusinessDays(iso: string, n: number): string {
  let d = iso;
  if (n === 0) {
    while (!isBusinessDay(d)) d = addDays(d, 1);
    return d;
  }
  let left = n;
  while (left > 0) {
    d = addDays(d, 1);
    if (isBusinessDay(d)) left -= 1;
  }
  return d;
}

/**
 * Business days from `from` to `to`: the number of business days d with
 * from < d ≤ to (negative when `to` is earlier). 0 for the same day.
 */
export function businessDaysBetween(from: string, to: string): number {
  if (to < from) return -businessDaysBetween(to, from);
  let n = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (isBusinessDay(d)) n += 1;
  return n;
}
