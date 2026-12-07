// Amortization schedules: level-payment (mortgages and amortising private
// loans) and interest-only with a balloon, with optional extra principal.
import type { DateTime } from "luxon";
import { addMonths, iso } from "./dates.js";
import { LoanError } from "./errors.js";
import { Dec, ZERO, accrue, cents, money } from "./money.js";
import { MONTHS_PER_PERIOD, type LoanTerms } from "./terms.js";

export interface ScheduleRow {
  n: number;
  date: string;
  payment: string;
  interest: string;
  principal: string;
  /** Extra principal paid with this payment (only when extras were asked for). */
  extra?: string;
  balance: string;
}

/** Extra principal on top of the scheduled payment. */
export interface ExtraPrincipal {
  /** Paid with every payment. */
  recurring?: Dec;
  /** Paid once, with payment number lump.atPayment. */
  lump?: { amount: Dec; atPayment: number };
}

export interface Schedule {
  /** The scheduled (level) payment, or the regular interest-only payment. */
  payment: string;
  maturityDate: string;
  rows: ScheduleRow[];
  totals: { payments: string; interest: string; principal: string };
}

/** Internal row: Decimals and DateTimes, for payoff quotes. */
export interface Period {
  n: number;
  date: DateTime;
  interest: Dec;
  principal: Dec;
  extra: Dec;
  balance: Dec;
}

const periodsPerYear = (t: LoanTerms) => 12 / MONTHS_PER_PERIOD[t.frequency];

/** The rate per period: annualRate / periods a year (r = annual / 12 for monthly). */
export function periodicRate(t: LoanTerms): Dec {
  return t.annualRate.div(periodsPerYear(t));
}

/**
 * The level payment P = L.r / (1 - (1 + r)^-n), rounded to cents half-up;
 * L / n at a zero rate.
 */
export function levelPayment(principal: Dec, rate: Dec, n: number): Dec {
  if (rate.isZero()) return cents(principal.div(n));
  const one = new Dec(1);
  return cents(principal.mul(rate).div(one.minus(one.plus(rate).pow(-n))));
}

/** The regular scheduled payment for the loan (level, or the interest-only payment on a 30/360-style period). */
export function scheduledPayment(t: LoanTerms): Dec {
  if (t.amortization === "level") return levelPayment(t.principal, periodicRate(t), t.termPeriods);
  return cents(t.principal.mul(periodicRate(t)));
}

/** Payment date k (1-based): k-1 periods after the first payment date. */
export function paymentDate(t: LoanTerms, k: number): DateTime {
  return addMonths(t.firstPaymentDate, (k - 1) * MONTHS_PER_PERIOD[t.frequency]);
}

/**
 * Interest for one period, rounded to cents. Mortgages: balance x r / 12
 * regardless of the days in the month. Private loans: simple interest under
 * the loan's day count from the previous payment date (or funding).
 * Extend here: odd-days interest on a mortgage's first period, rate resets
 * (ARMs), interest on a 365/366 basis.
 */
function periodInterest(t: LoanTerms, balance: Dec, from: DateTime, to: DateTime): Dec {
  if (t.kind === "mortgage") return cents(balance.mul(periodicRate(t)));
  return accrue(balance, t.annualRate, t.dayCount, from, to);
}

/**
 * The periods, all payments assumed made on time. The last payment pays the
 * remaining balance, so it absorbs the rounding and the balance ends at
 * exactly 0.00. With extras, the loan ends as soon as the balance is paid.
 */
export function periods(t: LoanTerms, extra: ExtraPrincipal = {}): Period[] {
  const payment = scheduledPayment(t);
  const out: Period[] = [];
  let balance = t.principal;
  let prev = t.fundingDate;
  for (let n = 1; n <= t.termPeriods && balance.gt(0); n++) {
    const date = paymentDate(t, n);
    const interest = periodInterest(t, balance, prev, date);
    let principal = t.amortization === "level" ? Dec.max(ZERO, payment.minus(interest)) : ZERO;
    if (n === t.termPeriods || principal.gte(balance)) principal = balance;
    let extraPaid = (extra.recurring ?? ZERO).plus(extra.lump?.atPayment === n ? extra.lump.amount : ZERO);
    extraPaid = Dec.min(extraPaid, balance.minus(principal));
    balance = balance.minus(principal).minus(extraPaid);
    out.push({ n, date, interest, principal, extra: extraPaid, balance });
    prev = date;
  }
  return out;
}

function sum(xs: Dec[]): Dec {
  return xs.reduce((a, b) => a.plus(b), ZERO);
}

export function buildSchedule(t: LoanTerms, extra?: ExtraPrincipal): Schedule {
  const ps = periods(t, extra);
  const withExtra = extra?.recurring !== undefined || extra?.lump !== undefined;
  const rows = ps.map((p) => ({
    n: p.n,
    date: iso(p.date),
    payment: money(p.interest.plus(p.principal).plus(p.extra)),
    interest: money(p.interest),
    principal: money(p.principal),
    ...(withExtra ? { extra: money(p.extra) } : {}),
    balance: money(p.balance),
  }));
  const interest = sum(ps.map((p) => p.interest));
  const principal = sum(ps.map((p) => p.principal.plus(p.extra)));
  return {
    payment: money(scheduledPayment(t)),
    maturityDate: iso(paymentDate(t, t.termPeriods)),
    rows,
    totals: { payments: money(interest.plus(principal)), interest: money(interest), principal: money(principal) },
  };
}

/**
 * The schedule with extra principal, next to the one without: shows the
 * shortened term and the interest saved.
 */
export function scheduleWithExtra(t: LoanTerms, extra: ExtraPrincipal) {
  if (extra.lump && extra.lump.atPayment > t.termPeriods) {
    throw new LoanError(400, `lumpAt must be a payment number from 1 to ${t.termPeriods}`);
  }
  const base = buildSchedule(t);
  const sched = buildSchedule(t, extra);
  const last = sched.rows[sched.rows.length - 1];
  return {
    ...sched,
    comparison: {
      scheduledPayments: base.rows.length,
      actualPayments: sched.rows.length,
      periodsSaved: base.rows.length - sched.rows.length,
      payoffDate: last.date,
      scheduledInterest: base.totals.interest,
      totalInterest: sched.totals.interest,
      interestSaved: money(new Dec(base.totals.interest).minus(sched.totals.interest)),
    },
  };
}
