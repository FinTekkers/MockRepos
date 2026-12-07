// Payoff quotes: what it costs to repay the loan in full on a date.
import type { DateTime } from "luxon";
import { addMonths, iso, parseDate } from "./dates.js";
import { LoanError } from "./errors.js";
import { Dec, ZERO, accrue, cents, days, money, perDiem } from "./money.js";
import { paymentDate, periods } from "./schedule.js";
import type { FeeTier, LoanTerms } from "./terms.js";

/** The fee tier the date falls in (date before fundingDate + withinMonths), if any. */
export function feeTier(t: LoanTerms, date: DateTime): FeeTier | undefined {
  return t.prepaymentFee.find((tier) => date < addMonths(t.fundingDate, tier.withinMonths));
}

/** The prepayment fee on `prepaid` principal paid on `date`, rounded to cents. */
export function prepaymentFee(t: LoanTerms, date: DateTime, prepaid: Dec): Dec {
  const tier = feeTier(t, date);
  return tier ? cents(prepaid.mul(tier.rate)) : ZERO;
}

/**
 * A payoff quote for `dateStr`, assuming every scheduled payment on or
 * before that date was made on time and nothing else was paid:
 *
 *   principal  the balance after the last payment on or before the date
 *              (a payment due on the payoff date counts as made);
 *   interest   accrued on that balance from that payment date (or funding)
 *              to the payoff date, under the loan's day count;
 *   fee        the prepayment fee tier the payoff date falls in, on the
 *              principal prepaid;
 *   perDiem    one more day's interest, for a payoff that arrives late.
 *
 * With goodThroughStr, also the amount that pays the loan off on any day up
 * to that date: interest accrued to the good-through date, the fee as of
 * the quote date. It must fall before the next scheduled payment.
 *
 * Extend here: actual payment history instead of the schedule, late fees,
 * escrow balances, recording/release fees.
 */
export function payoffQuote(t: LoanTerms, dateStr: unknown, goodThroughStr?: unknown) {
  if (dateStr === undefined) throw new LoanError(400, "date is required (YYYY-MM-DD)");
  const date = parseDate(dateStr, "date");
  const maturity = paymentDate(t, t.termPeriods);
  if (date < t.fundingDate) throw new LoanError(400, `date is before the loan was funded (${iso(t.fundingDate)})`);
  if (date > maturity) throw new LoanError(400, `date is after the loan matured (${iso(maturity)})`);

  const ps = periods(t);
  const made = ps.filter((p) => p.date <= date);
  const last = made[made.length - 1];
  const next = ps[made.length];
  const balance = last ? last.balance : t.principal;
  const from = last ? last.date : t.fundingDate;
  const interest = accrue(balance, t.annualRate, t.dayCount, from, date);
  const tier = feeTier(t, date);
  const fee = prepaymentFee(t, date, balance);
  const total = balance.plus(interest).plus(fee);

  let goodThrough;
  if (goodThroughStr !== undefined) {
    const gt = parseDate(goodThroughStr, "goodThrough");
    if (gt < date) throw new LoanError(400, "goodThrough must be on or after date");
    if (next && gt >= next.date) {
      throw new LoanError(400, `goodThrough must be before the next payment date (${iso(next.date)})`);
    }
    if (!next && gt > maturity) throw new LoanError(400, `goodThrough is after maturity (${iso(maturity)})`);
    const gtInterest = accrue(balance, t.annualRate, t.dayCount, from, gt);
    goodThrough = {
      date: iso(gt),
      interestDays: days(t.dayCount, from, gt),
      accruedInterest: money(gtInterest),
      total: money(balance.plus(gtInterest).plus(fee)),
    };
  }

  return {
    loanId: t.id,
    payoffDate: iso(date),
    paymentsMade: made.length,
    lastPaymentDate: last ? iso(last.date) : null,
    nextPaymentDate: next ? iso(next.date) : null,
    principal: money(balance),
    accruedInterest: money(interest),
    interestFrom: iso(from),
    interestDays: days(t.dayCount, from, date),
    dayCount: t.dayCount,
    prepaymentFee: {
      rate: tier ? tier.rate.toString() : "0",
      withinMonths: tier ? tier.withinMonths : null,
      amount: money(fee),
    },
    total: money(total),
    perDiem: perDiem(balance, t.annualRate, t.dayCount).toDecimalPlaces(4).toFixed(4),
    ...(goodThrough ? { goodThrough } : {}),
  };
}
