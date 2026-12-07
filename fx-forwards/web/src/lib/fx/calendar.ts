/**
 * Settlement dates on holiday calendars: business days, the spot value
 * date, and forward value dates by tenor (modified following, end-of-month
 * rule). Dates are ISO strings treated as UTC days.
 *
 * Spot (T+2, or T+1 for USD/CAD), counted the usual way:
 * - each day before the last must be a business day for the pair's
 *   non-USD currencies (a USD holiday there does not stop the count; for a
 *   pure USD/xxx pair that means only xxx's calendar);
 * - the value date itself must be a business day for both currencies and
 *   must not be a USD holiday, even for a cross such as EUR/JPY (the
 *   USD-holiday rule: crosses settle through USD).
 *
 * Forward dates run from spot: 1W adds 7 days; nM / nY add months
 * (clamped to the month's length). The end-of-month rule: when spot is the
 * last good day of its month, the forward is the last good day of the
 * target month. Then modified following: roll forward to a good day, unless
 * that crosses into the next month, in which case roll back. A good day is
 * a business day for both currencies and not a USD holiday.
 *
 * ON and TN are the pre-spot dates: ON is value today (T), TN is value
 * tomorrow (the next good day after T). When spot is T+1 there is no TN.
 *
 * Extend here: per-pair exceptions (e.g. Latin American T+2 counted on USD
 * only), broken dates, IMM dates, cut-off times, or holidays beyond the
 * years in data/holidays/ (outside them only weekends are known).
 */
import { CURRENCY_INFO, spotLag } from "./currencies";
import type { Currency, HolidayCalendars, Tenor } from "./types";

const DAY_MS = 86_400_000;

const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  return fromMs(toMs(iso) + days * DAY_MS);
}

/** Calendar days from `a` to `b` (negative when b is earlier). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toMs(b) - toMs(a)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekday(iso: string): number {
  return new Date(toMs(iso)).getUTCDay();
}

export const isWeekend = (iso: string) => weekday(iso) === 0 || weekday(iso) === 6;

/** `iso` plus `months`, the day clamped to the target month's length. */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate();
  target.setUTCDate(Math.min(d, last));
  return fromMs(target.getTime());
}

const sameMonth = (a: string, b: string) => a.slice(0, 7) === b.slice(0, 7);

/** A day the calendars skip: which centre was closed and why. */
export interface SkippedDay {
  date: string;
  currency: Currency;
  name: string;
}

/** Holiday lookups over the loaded calendars. */
export class Calendars {
  private readonly byCurrency: Map<Currency, Map<string, string>>;

  constructor(readonly calendars: HolidayCalendars) {
    this.byCurrency = new Map(
      Object.values(calendars).map((c) => [
        c.currency,
        new Map(c.holidays.map((h) => [h.date, h.name] as const)),
      ])
    );
  }

  /** The holiday's name, if `date` is a holiday for `currency`. */
  holiday(currency: Currency, date: string): string | undefined {
    return this.byCurrency.get(currency)?.get(date);
  }

  isBusinessDay(currency: Currency, date: string): boolean {
    return !isWeekend(date) && this.holiday(currency, date) === undefined;
  }

  /** The holidays (not weekends) closing any of `currencies` on `date`. */
  closures(currencies: Currency[], date: string): SkippedDay[] {
    const out: SkippedDay[] = [];
    for (const currency of currencies) {
      const name = this.holiday(currency, date);
      if (name !== undefined) out.push({ date, currency, name });
    }
    return out;
  }

  /** Whether `date` is within every calendar's covered years. */
  covers(currencies: Currency[], date: string): boolean {
    const year = Number(date.slice(0, 4));
    return currencies.every((c) => {
      const cal = this.calendars[c];
      return cal !== undefined && year >= cal.from && year <= cal.to;
    });
  }
}

/** The calendars that apply to a pair: both currencies, plus USD for a
 * cross (the USD-holiday rule). */
export function pairCurrencies(base: Currency, quote: Currency): Currency[] {
  const set = new Set<Currency>([base, quote, "USD"]);
  return [...set];
}

/** A value-date test for the pair: business day for both currencies and
 * not a USD holiday. */
export function goodValueDay(
  cals: Calendars,
  base: Currency,
  quote: Currency
): (date: string) => boolean {
  const all = pairCurrencies(base, quote);
  return (date) => all.every((c) => cals.isBusinessDay(c, date));
}

export interface DateResult {
  date: string;
  /** Holidays passed over on the way (weekends are not listed). */
  skipped: SkippedDay[];
}

/** The spot value date for a trade on `trade`; see the file comment. */
export function spotDate(
  trade: string,
  base: Currency,
  quote: Currency,
  cals: Calendars
): DateResult {
  if (base === quote) throw new Error(`${base}/${quote} is not a pair`);
  const lag = spotLag(base, quote);
  const nonUsd = [base, quote].filter((c) => c !== "USD");
  const all = pairCurrencies(base, quote);
  const skipped: SkippedDay[] = [];
  let date = trade;
  for (let step = 1; step <= lag; step++) {
    const last = step === lag;
    // Intermediate days: non-USD calendars only. The value date: all.
    const need = last ? all : nonUsd.length ? nonUsd : all;
    date = addDays(date, 1);
    while (!need.every((c) => cals.isBusinessDay(c, date))) {
      skipped.push(...cals.closures(need, date));
      date = addDays(date, 1);
    }
  }
  return { date, skipped };
}

/** Roll `date` to a good day: forward, or back if that changes month. */
export function modifiedFollowing(
  date: string,
  good: (date: string) => boolean
): string {
  let next = date;
  while (!good(next)) next = addDays(next, 1);
  if (sameMonth(next, date)) return next;
  let prev = date;
  while (!good(prev)) prev = addDays(prev, -1);
  return prev;
}

/** The last good day of `date`'s month. */
export function lastGoodDayOfMonth(
  date: string,
  good: (date: string) => boolean
): string {
  const [y, m] = date.split("-").map(Number);
  let d = fromMs(Date.UTC(y, m, 0));
  while (!good(d)) d = addDays(d, -1);
  return d;
}

export interface ForwardDate {
  /** The adjusted value date. */
  date: string;
  /** Before adjustment: spot + the tenor (under EOM, the target month's
   * last calendar day). */
  unadjusted: string;
}

/** The value date `tenor` after spot (1W / nM / nY only). */
export function forwardDate(
  spot: string,
  tenor: string,
  good: (date: string) => boolean
): ForwardDate {
  const match = /^(\d+)([WMY])$/.exec(tenor);
  if (!match) throw new Error(`Not a forward tenor: ${tenor}`);
  const n = Number(match[1]);
  if (match[2] === "W") {
    const unadjusted = addDays(spot, 7 * n);
    return { date: modifiedFollowing(unadjusted, good), unadjusted };
  }
  const months = match[2] === "Y" ? 12 * n : n;
  const target = addMonths(spot, months);
  if (lastGoodDayOfMonth(spot, good) === spot) {
    // End-of-month rule: the target month's last good day, rolled back
    // from its last calendar day.
    const [y, m] = target.split("-").map(Number);
    const monthEnd = fromMs(Date.UTC(y, m, 0));
    return { date: lastGoodDayOfMonth(target, good), unadjusted: monthEnd };
  }
  return { date: modifiedFollowing(target, good), unadjusted: target };
}

export interface TenorDate {
  tenor: Tenor;
  /** null when the tenor does not exist for the pair (TN when spot is T+1)
   * or the trade date is not a good day (ON). */
  date: string | null;
  /** Forward tenors: the date before adjustment. */
  unadjusted?: string;
}

/** Every tenor's value date for a trade on `trade`, given its spot date. */
export function tenorDates(
  trade: string,
  spot: string,
  tenors: readonly Tenor[],
  good: (date: string) => boolean
): TenorDate[] {
  let tom = addDays(trade, 1);
  while (!good(tom)) tom = addDays(tom, 1);
  return tenors.map((tenor) => {
    if (tenor === "ON") return { tenor, date: good(trade) && trade < spot ? trade : null };
    if (tenor === "TN") return { tenor, date: tom < spot ? tom : null };
    return { tenor, ...forwardDate(spot, tenor, good) };
  });
}

/** The holidays on the days between `from` and `to` (either order, `to`
 * excluded): what a roll from `from` to `to` passed over. */
export function holidaysBetween(
  cals: Calendars,
  currencies: Currency[],
  from: string,
  to: string
): SkippedDay[] {
  const step = from <= to ? 1 : -1;
  const out: SkippedDay[] = [];
  for (let d = from; d !== to; d = addDays(d, step)) out.push(...cals.closures(currencies, d));
  return out;
}

/** "New York (USD)" etc., for the calendars a pair uses. */
export function calendarLabels(currencies: Currency[]): string[] {
  return currencies.map((c) => `${CURRENCY_INFO[c].centre} (${c})`);
}
