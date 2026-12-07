/**
 * Builds data/holidays/<CCY>.json from published rules (no network, no
 * market-data vendor). FinTekkers itself only exposes the US_SIFMA calendar
 * (through valuation-service), so these lists are produced here. Run:
 *
 *   npx tsx scripts/holidays.ts          # writes data/holidays/*.json
 *
 * Only weekday closures are listed (a holiday on a weekend that is not
 * moved changes nothing). Each centre's rules are in RULES below and in
 * the README. Easter is the Gregorian computus (Meeus/Jones/Butcher); the
 * Japanese equinoxes use the standard approximation, valid 1980–2099.
 *
 * Extend here: more years (change YEARS), more centres, or one-off closures
 * (royal funerals, coronations, Olympic moves) via EXTRA.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Currency, Holiday, HolidayCalendar } from "../web/src/lib/fx/types";

export const YEARS = [2025, 2026, 2027] as const;

const iso = (y: number, m: number, d: number) =>
  new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const dow = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const plus = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const isWeekend = (date: string) => dow(date) === 0 || dow(date) === 6;

/** Gregorian Easter Sunday (anonymous Gregorian algorithm). */
export function easter(y: number): string {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(y, month, day);
}

/** The nth `weekday` (0 = Sunday) of the month; n = -1 for the last. */
export function nthWeekday(y: number, m: number, weekday: number, n: number): string {
  if (n > 0) {
    const first = iso(y, m, 1);
    const offset = (weekday - dow(first) + 7) % 7;
    return plus(first, offset + 7 * (n - 1));
  }
  const last = iso(y, m + 1, 0);
  return plus(last, -((dow(last) - weekday + 7) % 7));
}

/** The last `weekday` on or before the given day (Victoria Day). */
const weekdayOnOrBefore = (date: string, weekday: number) =>
  plus(date, -((dow(date) - weekday + 7) % 7));

/** Saturday or Sunday → the following Monday. */
const toMonday = (date: string) =>
  dow(date) === 6 ? plus(date, 2) : dow(date) === 0 ? plus(date, 1) : date;
/** Sunday → Monday; Saturday stays (not observed on a weekday). */
const sundayToMonday = (date: string) => (dow(date) === 0 ? plus(date, 1) : date);

/** Christmas and Boxing Day with UK/Commonwealth substitute days. */
function christmasBoxing(y: number): Holiday[] {
  const xmas = iso(y, 12, 25);
  switch (dow(xmas)) {
    case 6: // Sat: Christmas → Mon 27, Boxing → Tue 28
      return [
        { date: iso(y, 12, 27), name: "Christmas Day (substitute)" },
        { date: iso(y, 12, 28), name: "Boxing Day (substitute)" },
      ];
    case 0: // Sun: Boxing Mon 26, Christmas → Tue 27
      return [
        { date: iso(y, 12, 26), name: "Boxing Day" },
        { date: iso(y, 12, 27), name: "Christmas Day (substitute)" },
      ];
    case 5: // Fri: Boxing (Sat) → Mon 28
      return [
        { date: xmas, name: "Christmas Day" },
        { date: iso(y, 12, 28), name: "Boxing Day (substitute)" },
      ];
    default:
      return [
        { date: xmas, name: "Christmas Day" },
        { date: iso(y, 12, 26), name: "Boxing Day" },
      ];
  }
}

const named = (name: string, date: string): Holiday => ({ date, name });

/** USD: Federal Reserve holidays (FX USD settlement runs on Fedwire). A
 * Sunday holiday moves to Monday; a Saturday one is not moved. */
function usd(y: number): Holiday[] {
  return [
    named("New Year's Day", sundayToMonday(iso(y, 1, 1))),
    named("Martin Luther King Jr. Day", nthWeekday(y, 1, 1, 3)),
    named("Washington's Birthday", nthWeekday(y, 2, 1, 3)),
    named("Memorial Day", nthWeekday(y, 5, 1, -1)),
    named("Juneteenth", sundayToMonday(iso(y, 6, 19))),
    named("Independence Day", sundayToMonday(iso(y, 7, 4))),
    named("Labor Day", nthWeekday(y, 9, 1, 1)),
    named("Columbus Day", nthWeekday(y, 10, 1, 2)),
    named("Veterans Day", sundayToMonday(iso(y, 11, 11))),
    named("Thanksgiving Day", nthWeekday(y, 11, 4, 4)),
    named("Christmas Day", sundayToMonday(iso(y, 12, 25))),
  ];
}

/** EUR: TARGET2 closing days. Fixed dates, never moved. */
function eur(y: number): Holiday[] {
  const e = easter(y);
  return [
    named("New Year's Day", iso(y, 1, 1)),
    named("Good Friday", plus(e, -2)),
    named("Easter Monday", plus(e, 1)),
    named("Labour Day", iso(y, 5, 1)),
    named("Christmas Day", iso(y, 12, 25)),
    named("Christmas Holiday", iso(y, 12, 26)),
  ];
}

/** GBP: England and Wales bank holidays (Banking and Financial Dealings
 * Act 1971 plus royal proclamations), with substitute days. */
function gbp(y: number): Holiday[] {
  const e = easter(y);
  return [
    named("New Year's Day", toMonday(iso(y, 1, 1))),
    named("Good Friday", plus(e, -2)),
    named("Easter Monday", plus(e, 1)),
    named("Early May bank holiday", nthWeekday(y, 5, 1, 1)),
    named("Spring bank holiday", nthWeekday(y, 5, 1, -1)),
    named("Summer bank holiday", nthWeekday(y, 8, 1, -1)),
    ...christmasBoxing(y),
  ];
}

/** Japan's vernal / autumnal equinox day (approximation, 1980–2099). */
export function equinox(y: number, autumn: boolean): string {
  const base = autumn ? 23.2488 : 20.8431;
  const day = Math.floor(base + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4));
  return iso(y, autumn ? 9 : 3, day);
}

/** JPY: Tokyo bank holidays. National holidays (Act on National
 * Holidays), the citizens' holiday (a day between two holidays), the
 * substitute holiday (a Sunday holiday moves to the next non-holiday), plus
 * the bank closures on 2–3 January and 31 December. */
function jpy(y: number): Holiday[] {
  const national: Holiday[] = [
    named("New Year's Day", iso(y, 1, 1)),
    named("Coming of Age Day", nthWeekday(y, 1, 1, 2)),
    named("National Foundation Day", iso(y, 2, 11)),
    named("Emperor's Birthday", iso(y, 2, 23)),
    named("Vernal Equinox Day", equinox(y, false)),
    named("Showa Day", iso(y, 4, 29)),
    named("Constitution Memorial Day", iso(y, 5, 3)),
    named("Greenery Day", iso(y, 5, 4)),
    named("Children's Day", iso(y, 5, 5)),
    named("Marine Day", nthWeekday(y, 7, 1, 3)),
    named("Mountain Day", iso(y, 8, 11)),
    named("Respect for the Aged Day", nthWeekday(y, 9, 1, 3)),
    named("Autumnal Equinox Day", equinox(y, true)),
    named("Sports Day", nthWeekday(y, 10, 1, 2)),
    named("Culture Day", iso(y, 11, 3)),
    named("Labour Thanksgiving Day", iso(y, 11, 23)),
  ];
  const isNational = (d: string) => national.some((h) => h.date === d);
  const out = [...national];
  // Citizens' holiday: a non-Sunday day between two national holidays.
  for (const h of national) {
    const mid = plus(h.date, 1);
    if (!isNational(mid) && isNational(plus(h.date, 2)) && dow(mid) !== 0) {
      out.push(named("Citizens' Holiday", mid));
    }
  }
  // Substitute holiday: a holiday on Sunday → the next non-holiday day.
  for (const h of national) {
    if (dow(h.date) !== 0) continue;
    let d = plus(h.date, 1);
    while (out.some((x) => x.date === d)) d = plus(d, 1);
    out.push(named("Substitute Holiday", d));
  }
  out.push(
    named("Bank Holiday", iso(y, 1, 2)),
    named("Bank Holiday", iso(y, 1, 3)),
    named("Bank Holiday", iso(y, 12, 31))
  );
  return out;
}

/** CHF: Zurich bank holidays (SIX SIC closing days). */
function chf(y: number): Holiday[] {
  const e = easter(y);
  return [
    named("New Year's Day", iso(y, 1, 1)),
    named("Berchtold's Day", iso(y, 1, 2)),
    named("Good Friday", plus(e, -2)),
    named("Easter Monday", plus(e, 1)),
    named("Labour Day", iso(y, 5, 1)),
    named("Ascension Day", plus(e, 39)),
    named("Whit Monday", plus(e, 50)),
    named("Swiss National Day", iso(y, 8, 1)),
    named("Christmas Day", iso(y, 12, 25)),
    named("St. Stephen's Day", iso(y, 12, 26)),
  ];
}

/** CAD: Toronto (Ontario) bank holidays, federal statutory days plus
 * Ontario's Family Day and the Civic Holiday, with substitute days. */
function cad(y: number): Holiday[] {
  const e = easter(y);
  return [
    named("New Year's Day", toMonday(iso(y, 1, 1))),
    named("Family Day", nthWeekday(y, 2, 1, 3)),
    named("Good Friday", plus(e, -2)),
    named("Victoria Day", weekdayOnOrBefore(iso(y, 5, 24), 1)),
    named("Canada Day", toMonday(iso(y, 7, 1))),
    named("Civic Holiday", nthWeekday(y, 8, 1, 1)),
    named("Labour Day", nthWeekday(y, 9, 1, 1)),
    named("National Day for Truth and Reconciliation", toMonday(iso(y, 9, 30))),
    named("Thanksgiving Day", nthWeekday(y, 10, 1, 2)),
    named("Remembrance Day", toMonday(iso(y, 11, 11))),
    ...christmasBoxing(y),
  ];
}

/** AUD: Sydney (New South Wales) bank holidays, with substitute days. In
 * NSW, Anzac Day on a weekend is not moved. */
function aud(y: number): Holiday[] {
  const e = easter(y);
  return [
    named("New Year's Day", toMonday(iso(y, 1, 1))),
    named("Australia Day", toMonday(iso(y, 1, 26))),
    named("Good Friday", plus(e, -2)),
    named("Easter Monday", plus(e, 1)),
    named("Anzac Day", iso(y, 4, 25)),
    named("King's Birthday", nthWeekday(y, 6, 1, 2)),
    named("Bank Holiday", nthWeekday(y, 8, 1, 1)),
    named("Labour Day", nthWeekday(y, 10, 1, 1)),
    ...christmasBoxing(y),
  ];
}

export const RULES: Record<
  Currency,
  { centre: string; source: string; build: (y: number) => Holiday[] }
> = {
  USD: {
    centre: "New York (Federal Reserve)",
    source:
      "Federal Reserve holiday rules: 11 federal holidays; Sunday → Monday; a Saturday holiday is not moved (Fedwire open the Friday before).",
    build: usd,
  },
  EUR: {
    centre: "TARGET (Eurosystem)",
    source:
      "TARGET2 closing days: 1 Jan, Good Friday, Easter Monday, 1 May, 25 and 26 Dec; never moved.",
    build: eur,
  },
  GBP: {
    centre: "London",
    source:
      "England and Wales bank holidays (gov.uk rules): New Year, Good Friday, Easter Monday, first and last Monday of May, last Monday of August, Christmas, Boxing Day; weekend days substituted by the next weekdays.",
    build: gbp,
  },
  JPY: {
    centre: "Tokyo",
    source:
      "Japanese national holidays (Act on National Holidays, incl. citizens' and substitute holidays; equinoxes by the standard approximation) plus bank closures on 2-3 Jan and 31 Dec.",
    build: jpy,
  },
  CHF: {
    centre: "Zurich",
    source:
      "Zurich bank holidays (SIX SIC): 1-2 Jan, Good Friday, Easter Monday, 1 May, Ascension, Whit Monday, 1 Aug, 25-26 Dec; never moved.",
    build: chf,
  },
  CAD: {
    centre: "Toronto",
    source:
      "Ontario bank holidays: federal statutory holidays (incl. 30 Sep and 11 Nov) plus Family Day and the Civic Holiday; weekend days substituted by the next weekdays.",
    build: cad,
  },
  AUD: {
    centre: "Sydney",
    source:
      "New South Wales bank holidays: New Year, Australia Day, Good Friday, Easter Monday, Anzac Day (not moved), King's Birthday, Bank Holiday (1st Mon Aug), Labour Day, Christmas, Boxing Day; other weekend days substituted.",
    build: aud,
  },
};

/** One centre's calendar for YEARS: weekday closures, sorted, de-duplicated. */
export function buildCalendar(currency: Currency): HolidayCalendar {
  const rule = RULES[currency];
  const byDate = new Map<string, Holiday>();
  for (const y of YEARS) {
    for (const h of rule.build(y)) {
      if (isWeekend(h.date) || byDate.has(h.date)) continue;
      byDate.set(h.date, h);
    }
  }
  return {
    currency,
    centre: rule.centre,
    source: rule.source,
    from: YEARS[0],
    to: YEARS[YEARS.length - 1],
    holidays: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export function writeHolidays(dir: string): void {
  mkdirSync(dir, { recursive: true });
  for (const currency of Object.keys(RULES) as Currency[]) {
    const cal = buildCalendar(currency);
    writeFileSync(join(dir, `${currency}.json`), JSON.stringify(cal, null, 2) + "\n");
    console.log(`${currency}: ${cal.holidays.length} weekday holidays ${cal.from}-${cal.to}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeHolidays(join(dirname(fileURLToPath(import.meta.url)), "..", "data", "holidays"));
}
