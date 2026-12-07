// decimal.js arithmetic and date helpers. No amount goes through a JS float.
import Decimal from "decimal.js";

/** A private decimal.js constructor (40 significant digits, half-up), so the global one is untouched. */
export const Dec = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type Dec = Decimal;
export const ZERO = new Dec(0);

/** Cash amounts: cents, half-up. */
export const cents = (x: Decimal): Decimal => x.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
/** NAV per share and dealing prices: 4 decimals, half-up. */
export const perShare = (x: Decimal): Decimal => x.toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
/** Units issued or redeemed: 3 decimals, half-up. */
export const units = (x: Decimal): Decimal => x.toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

const DAY_MS = 86_400_000;
const ms = (d: string): number => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`not a YYYY-MM-DD date: ${d}`);
  const t = Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  if (new Date(t).toISOString().slice(0, 10) !== d) throw new Error(`not a calendar date: ${d}`);
  return t;
};

/** Actual calendar days from a to b (b − a). */
export const daysBetween = (a: string, b: string): number => Math.round((ms(b) - ms(a)) / DAY_MS);

/** The date n days after d. */
export const addDays = (d: string, n: number): string => new Date(ms(d) + n * DAY_MS).toISOString().slice(0, 10);

/** The same day n months later (negative: earlier); a day past the month's end clamps to its last day. */
export function addMonths(d: string, n: number, endOfMonth = false): string {
  ms(d);
  const y = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7)) - 1 + n;
  const ty = y + Math.floor(m / 12);
  const tm = ((m % 12) + 12) % 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const day = endOfMonth ? last : Math.min(Number(d.slice(8, 10)), last);
  return new Date(Date.UTC(ty, tm, day)).toISOString().slice(0, 10);
}

/** True when d is the last day of its month. */
export const isMonthEnd = (d: string): boolean => addDays(d, 1).slice(8, 10) === "01";
