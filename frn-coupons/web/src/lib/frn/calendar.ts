/**
 * Date helpers and the US government securities business-day calendar the
 * FRN lockout needs.
 *
 * Holidays: the 11 Federal Reserve holidays, by rule (a Sunday holiday is
 * observed Monday; a Saturday one is not moved, as on Fedwire).
 *
 * Extend here: SIFMA's early closes and its extra recommended closes (e.g.
 * Good Friday, which SIFMA recommends but the Fed does not), or one-off
 * closures such as national days of mourning.
 */

const DAY = 86_400_000;

export const toMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) => fromMs(toMs(date) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY);
export const dayOfWeek = (date: string) => new Date(toMs(date)).getUTCDay();

const iso = (y: number, m: number, d: number) => fromMs(Date.UTC(y, m - 1, d));

/** The last day of the month `m` (1–12) of year `y`. */
export const monthEnd = (y: number, m: number) => iso(y, m + 1, 0);

export const isMonthEnd = (date: string) => addDays(date, 1).slice(8) === "01";

/** `date` moved by `months`, clamped to the month's length; with `eom`, the
 * result is the month's last day (the FRN schedule: Jan 31, Apr 30, …). */
export function addMonths(date: string, months: number, eom = false): string {
  const [y, m, d] = date.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  const last = monthEnd(ty, tm);
  if (eom) return last;
  return iso(ty, tm, Math.min(d, Number(last.slice(8))));
}

/** The nth `weekday` (0 = Sunday) of month `m`; n = -1 for the last. */
export function nthWeekday(y: number, m: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = iso(y, m, 1);
    return addDays(first, ((weekday - dayOfWeek(first) + 7) % 7) + 7 * (n - 1));
  }
  const last = monthEnd(y, m);
  return addDays(last, -((dayOfWeek(last) - weekday + 7) % 7));
}

const sundayToMonday = (date: string) => (dayOfWeek(date) === 0 ? addDays(date, 1) : date);

/** Federal Reserve holidays in year `y` (weekday dates only matter). */
export function fedHolidays(y: number): string[] {
  return [
    sundayToMonday(iso(y, 1, 1)),
    nthWeekday(y, 1, 1, 3), // Martin Luther King Jr. Day
    nthWeekday(y, 2, 1, 3), // Washington's Birthday
    nthWeekday(y, 5, 1, -1), // Memorial Day
    sundayToMonday(iso(y, 6, 19)), // Juneteenth
    sundayToMonday(iso(y, 7, 4)),
    nthWeekday(y, 9, 1, 1), // Labor Day
    nthWeekday(y, 10, 1, 2), // Columbus Day
    sundayToMonday(iso(y, 11, 11)), // Veterans Day
    nthWeekday(y, 11, 4, 4), // Thanksgiving
    sundayToMonday(iso(y, 12, 25)),
  ];
}

const cache = new Map<number, Set<string>>();
function holidaySet(y: number): Set<string> {
  let s = cache.get(y);
  if (!s) cache.set(y, (s = new Set(fedHolidays(y))));
  return s;
}

export function isBusinessDay(date: string): boolean {
  const w = dayOfWeek(date);
  return w !== 0 && w !== 6 && !holidaySet(Number(date.slice(0, 4))).has(date);
}

/** The `n`th business day strictly before `date` (n ≥ 1). */
export function businessDaysBefore(date: string, n: number): string {
  let d = date;
  for (let k = 0; k < n; ) {
    d = addDays(d, -1);
    if (isBusinessDay(d)) k++;
  }
  return d;
}
