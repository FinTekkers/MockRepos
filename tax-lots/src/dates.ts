// Calendar dates as "YYYY-MM-DD" strings (which sort correctly as text).
// luxon, in UTC, does the arithmetic.
import { DateTime } from "luxon";
import { TaxLotError } from "./errors.js";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Validates "YYYY-MM-DD" (a real date); throws a 400 naming the field. */
export function parseDate(value: unknown, field: string): string {
  if (typeof value !== "string" || !ISO_DATE.test(value)) {
    throw new TaxLotError(400, `${field} must be a date as YYYY-MM-DD`);
  }
  if (!DateTime.fromISO(value, { zone: "utc" }).isValid) {
    throw new TaxLotError(400, `${field} is not a real date: ${value}`);
  }
  return value;
}

const dt = (d: string) => DateTime.fromISO(d, { zone: "utc" });

export function addDays(d: string, days: number): string {
  return dt(d).plus({ days }).toISODate() as string;
}

/**
 * Long term when the lot was held more than one year: the sale is after the
 * one-year anniversary of the open date (the holding period starts the day
 * after acquisition, so a sale on the anniversary is still short term).
 * A lot opened on 29 Feb has its anniversary on 28 Feb (luxon clamps).
 * Extend here: inherited/gifted lots, tacked holding periods after a wash sale.
 */
export function isLongTerm(openDate: string, saleDate: string): boolean {
  return saleDate > (dt(openDate).plus({ years: 1 }).toISODate() as string);
}

/** Whole calendar days from a to b (negative when b is earlier). */
export function daysBetween(a: string, b: string): number {
  return Math.round(dt(b).diff(dt(a), "days").days);
}
