/**
 * The page's view model: everything the tenor table shows for one pair and
 * trade date, built from the server load's data with the plain functions
 * in this folder. The page calls this reactively; tests call it directly.
 */
import {
  Calendars,
  calendarLabels,
  daysBetween,
  goodValueDay,
  holidaysBetween,
  pairCurrencies,
  spotDate,
  tenorDates,
  type SkippedDay,
} from "./calendar";
import { crossRate, CrossRateError, type CrossRate } from "./cross";
import { closeOn, depositRate, forwardOutright, forwardPoints, type RateUsed } from "./forwards";
import {
  TENORS,
  type Close,
  type Currency,
  type DepositRates,
  type HolidayCalendars,
  type PairHistory,
  type Tenor,
  type UsdPairRate,
} from "./types";

export interface QuoteInput {
  base: Currency;
  quote: Currency;
  tradeDate: string;
  pairs: PairHistory[];
  sofr: Close[];
  holidays: HolidayCalendars;
  depositRates: DepositRates;
}

export interface TenorRow {
  tenor: Tenor;
  valueDate: string | null;
  /** Calendar days from spot (negative before spot). */
  days: number | null;
  rateBase?: RateUsed;
  rateQuote?: RateUsed;
  outright: number | null;
  points: number | null;
}

export interface Quote {
  ok: true;
  base: Currency;
  quote: Currency;
  tradeDate: string;
  spot: CrossRate;
  spotDate: string;
  calendars: string[];
  /** Holidays passed over: on the way to spot and when rolling tenors. */
  skipped: SkippedDay[];
  rows: TenorRow[];
  /** Things to flag on the page, e.g. a stale close. */
  notes: string[];
}

export type QuoteResult = Quote | { ok: false; error: string };

/** The recorded USD pairs' closes on or before `date`. */
export function usdRatesOn(pairs: PairHistory[], date: string): UsdPairRate[] {
  const out: UsdPairRate[] = [];
  for (const p of pairs) {
    const c = closeOn(p.closes, date);
    if (c) out.push({ base: p.base, quote: p.quote, rate: c.close, date: c.date });
  }
  return out;
}

export function buildQuote(input: QuoteInput): QuoteResult {
  const { base, quote, tradeDate } = input;
  if (base === quote) return { ok: false, error: "Pick two different currencies." };
  let spot: CrossRate;
  try {
    spot = crossRate(base, quote, usdRatesOn(input.pairs, tradeDate));
  } catch (e) {
    if (e instanceof CrossRateError) {
      return { ok: false, error: `${e.message} on or before ${tradeDate}.` };
    }
    throw e;
  }
  const cals = new Calendars(input.holidays);
  const currencies = pairCurrencies(base, quote);
  const good = goodValueDay(cals, base, quote);
  const spotResult = spotDate(tradeDate, base, quote, cals);
  const dates = tenorDates(tradeDate, spotResult.date, TENORS, good);

  const notes: string[] = [];
  for (const leg of spot.legs) {
    if (leg.date !== tradeDate) {
      notes.push(`${leg.base}/${leg.quote}: no close on ${tradeDate}; using ${leg.date}.`);
    }
  }
  const last = dates.reduce((m, d) => (d.date && d.date > m ? d.date : m), tradeDate);
  if (!cals.covers(currencies, tradeDate) || !cals.covers(currencies, last)) {
    notes.push("Some dates fall outside the holiday lists' years: only weekends are skipped there.");
  }

  // Holidays passed over on the way to spot, then while rolling each
  // tenor's date (between its unadjusted and adjusted date).
  const skipped = [...spotResult.skipped];
  const seen = new Set(skipped.map((s) => `${s.date}|${s.currency}`));
  const rows: TenorRow[] = dates.map(({ tenor, date }) => {
    if (date === null) {
      return { tenor, valueDate: null, days: null, outright: null, points: null };
    }
    const days = daysBetween(spotResult.date, date);
    const rateBase = depositRate(base, tenor, tradeDate, input.sofr, input.depositRates);
    const rateQuote = depositRate(quote, tenor, tradeDate, input.sofr, input.depositRates);
    const outright =
      rateBase && rateQuote
        ? forwardOutright(spot.rate, base, quote, rateBase.rate, rateQuote.rate, days)
        : null;
    return {
      tenor,
      valueDate: date,
      days,
      rateBase,
      rateQuote,
      outright,
      points: outright === null ? null : forwardPoints(outright, spot.rate, quote),
    };
  });
  for (const d of dates) {
    if (!d.date || !d.unadjusted) continue;
    for (const s of holidaysBetween(cals, currencies, d.unadjusted, d.date)) {
      const key = `${s.date}|${s.currency}`;
      if (!seen.has(key)) {
        seen.add(key);
        skipped.push(s);
      }
    }
  }
  skipped.sort((a, b) => a.date.localeCompare(b.date) || a.currency.localeCompare(b.currency));

  return {
    ok: true,
    base,
    quote,
    tradeDate,
    spot,
    spotDate: spotResult.date,
    calendars: calendarLabels(currencies),
    skipped,
    rows,
    notes,
  };
}
