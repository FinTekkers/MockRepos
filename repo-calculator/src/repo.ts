// The repo maths: start cash, repo interest, repurchase price, coupons
// passed during the term, and the mark-to-market / margin call. Plain
// functions over RepoTrade (src/trade.ts); every amount is decimal.js.
//
// Conventions (the US Treasury repo market's usual ones, simplified):
// - Collateral market value = (clean + accrued) / 100 x face, to cents.
// - Start cash = market value x (1 - haircut), or market value / initial
//   margin ratio (102% -> MV / 1.02), to cents.
// - Repo interest is ACT/360 simple interest on the start cash:
//   term: cash x rate x days / 360, rounded once to cents;
//   open: sum over each calendar day of cash x that day's rate / 360 (the
//   latest fixing on or before the day; weekends and holidays carry the
//   previous fixing), rounded once to cents at the end.
// - Repurchase price = start cash + repo interest. Per 100 face it is the
//   dirty forward price the seller buys the collateral back at.
// - Coupons paid during the term (start excluded, end included) go to the
//   buyer, who holds the bonds, and are passed straight back to the seller
//   on the coupon date as a manufactured payment. They do not change the
//   repurchase price.
// - Mark-to-market: exposure = start cash + repo interest accrued to the
//   valuation date; required collateral = exposure / (1 - haircut) or
//   exposure x initial margin; excess = market value - required. A deficit
//   at or above the minimum transfer amount is a margin call on the seller;
//   an excess at or above it may be returned to the seller.
//
// Extend here: a holiday calendar (business-day end dates, no fixing on
// holidays), coupon reinvestment or deduction from the repurchase price
// instead of a manufactured payment, substitution, cash margin earning
// interest, GC vs specials rates, tri-party baskets, partial close-outs of
// an open repo, and margin thresholds (see collateral-margin/).
import type { DateTime } from "luxon";
import { accruedPer100, couponAmount, couponDates } from "./collateral.js";
import { actualDays, iso } from "./dates.js";
import { RepoError } from "./errors.js";
import { Dec, ZERO, cents, fixed, money } from "./money.js";
import { tradeJson, type RepoTrade } from "./trade.js";

/** Collateral valued on `date` at `clean` per 100. */
export function valueCollateral(t: RepoTrade, date: DateTime, clean: Dec) {
  const accrued = accruedPer100(t.collateral, date);
  const dirty = clean.plus(accrued);
  const marketValue = cents(dirty.div(100).mul(t.collateral.face));
  return { accrued, dirty, marketValue };
}

/** Start cash from the collateral's market value and the trade's margin. */
export function startCash(t: RepoTrade, marketValue: Dec): Dec {
  return cents(
    t.margin.kind === "haircut" ? marketValue.mul(new Dec(1).minus(t.margin.haircut)) : marketValue.div(t.margin.ratio)
  );
}

/** Collateral value required against `exposure`: the inverse of startCash, to cents. */
export function requiredCollateral(t: RepoTrade, exposure: Dec): Dec {
  return cents(
    t.margin.kind === "haircut" ? exposure.div(new Dec(1).minus(t.margin.haircut)) : exposure.mul(t.margin.ratio)
  );
}

/** The haircut a margin implies: h, or 1 - 1/ratio for an initial margin ratio. */
export function effectiveHaircut(t: RepoTrade): Dec {
  return t.margin.kind === "haircut" ? t.margin.haircut : new Dec(1).minus(new Dec(1).div(t.margin.ratio));
}

/** An open repo's rate on `day`: the latest fixing on or before it. */
export function rateOn(t: RepoTrade, day: DateTime): Dec {
  const fixings = t.rateFixings ?? [];
  let rate: Dec | undefined;
  for (const f of fixings) if (f.date <= day) rate = f.rate;
  if (!rate) throw new RepoError(400, `no rate fixing on or before ${iso(day)}`);
  return rate;
}

export interface DailyAccrual {
  date: string;
  rate: string;
  /** That day's interest, unrounded (shown to 6 places). */
  interest: string;
  /** Interest accrued through that day, to cents. */
  accrued: string;
}

/** Repo interest on `cash` from the start date to `to` (to excluded), to cents, plus the open repo's daily rows. */
export function repoInterest(t: RepoTrade, cash: Dec, to: DateTime): { days: number; interest: Dec; daily?: DailyAccrual[] } {
  const days = actualDays(t.startDate, to);
  if (t.repoRate) return { days, interest: cents(cash.mul(t.repoRate).mul(days).div(360)) };
  const daily: DailyAccrual[] = [];
  let total = ZERO;
  for (let d = t.startDate; d < to; d = d.plus({ days: 1 })) {
    const rate = rateOn(t, d);
    const interest = cash.mul(rate).div(360);
    total = total.plus(interest);
    daily.push({ date: iso(d), rate: rate.toString(), interest: fixed(interest, 6), accrued: money(total) });
  }
  return { days, interest: cents(total), daily };
}

/** The coupons paid in (start, to] and passed back to the seller. */
export function manufacturedPayments(t: RepoTrade, to: DateTime) {
  const amount = money(couponAmount(t.collateral));
  return couponDates(t.collateral, t.startDate, to).map((d) => ({
    date: iso(d),
    amount,
    paidBy: "buyer (cash lender)",
    paidTo: "seller (cash borrower)",
  }));
}

/** The start leg: what the collateral is worth and how much cash it raises. */
export function startLeg(t: RepoTrade) {
  const v = valueCollateral(t, t.startDate, t.cleanPrice);
  return { ...v, cash: startCash(t, v.marketValue) };
}

/**
 * The repo's two legs. For an open repo `closeDate` is the day it is closed
 * (interest runs to it); a term repo ends on its endDate.
 */
export function quote(t: RepoTrade, closeDate?: DateTime) {
  const end = t.endDate ?? closeDate;
  if (!end) throw new RepoError(400, "an open repo needs closeDate: the date it is closed and the interest runs to");
  if (t.endDate && closeDate) throw new RepoError(400, "closeDate is for open repos; this term repo ends on its endDate");
  if (end <= t.startDate) throw new RepoError(400, "closeDate must be after startDate");
  if (end > t.collateral.maturityDate) throw new RepoError(400, "closeDate must be on or before collateral.maturityDate");

  const s = startLeg(t);
  const { days, interest, daily } = repoInterest(t, s.cash, end);
  const repurchase = s.cash.plus(interest);
  const coupons = manufacturedPayments(t, end);
  const sign = t.direction === "repo" ? 1 : -1; // + = cash we receive
  const flows = [
    { date: iso(t.startDate), amount: money(s.cash.mul(sign)), what: "start: cash for collateral" },
    ...coupons.map((c) => ({ date: c.date, amount: money(new Dec(c.amount).mul(sign)), what: "manufactured coupon payment" })),
    { date: iso(end), amount: money(repurchase.mul(-sign)), what: "end: repurchase price for collateral" },
  ];
  return {
    trade: tradeJson(t),
    start: {
      date: iso(t.startDate),
      cleanPrice: t.cleanPrice.toString(),
      accruedInterest: fixed(s.accrued, 6),
      dirtyPrice: fixed(s.dirty, 6),
      marketValue: money(s.marketValue),
      haircut: fixed(effectiveHaircut(t), 6),
      startCash: money(s.cash),
    },
    end: {
      date: iso(end),
      days,
      repoInterest: money(interest),
      repurchasePrice: money(repurchase),
      repurchasePricePer100: fixed(repurchase.div(t.collateral.face).mul(100), 6),
      ...(t.repoRate ? { repoRate: t.repoRate.toString() } : {}),
    },
    ...(daily ? { daily } : {}),
    manufacturedPayments: coupons,
    cashFlows: flows,
  };
}

/**
 * Marks the repo to market on `date` at `clean` per 100. `minimumTransfer`
 * (dollars, default 0) suppresses calls and returns smaller than it.
 */
export function markToMarket(t: RepoTrade, date: DateTime, clean: Dec, minimumTransfer: Dec = ZERO) {
  if (date < t.startDate) throw new RepoError(400, "valuationDate must be on or after startDate");
  if (t.endDate && date > t.endDate) throw new RepoError(400, "valuationDate must be on or before endDate");
  if (date >= t.collateral.maturityDate) throw new RepoError(400, "valuationDate must be before collateral.maturityDate");

  const s = startLeg(t);
  const v = valueCollateral(t, date, clean);
  const { days, interest } = repoInterest(t, s.cash, date);
  const exposure = s.cash.plus(interest);
  const required = requiredCollateral(t, exposure);
  const excess = v.marketValue.minus(required);

  let action: "call" | "return" | "none" = "none";
  if (excess.isNeg() && excess.abs().gte(minimumTransfer) && !excess.isZero()) action = "call";
  else if (excess.isPos() && excess.gte(minimumTransfer) && !excess.isZero()) action = "return";
  const weDeliver = (action === "call") === (t.direction === "repo");
  const margin =
    action === "none"
      ? { action, amount: "0.00", note: excess.isZero() ? "exactly margined" : "below the minimum transfer amount" }
      : {
          action,
          amount: money(excess.abs()),
          from: action === "call" ? "seller (cash borrower)" : "buyer (cash lender)",
          to: action === "call" ? "buyer (cash lender)" : "seller (cash borrower)",
          us: weDeliver ? "we deliver" : "we receive",
        };

  return {
    trade: tradeJson(t),
    valuationDate: iso(date),
    collateral: {
      cleanPrice: clean.toString(),
      accruedInterest: fixed(v.accrued, 6),
      dirtyPrice: fixed(v.dirty, 6),
      marketValue: money(v.marketValue),
      startMarketValue: money(s.marketValue),
      change: money(v.marketValue.minus(s.marketValue)),
    },
    exposure: {
      startCash: money(s.cash),
      days,
      repoInterestAccrued: money(interest),
      total: money(exposure),
    },
    requiredCollateral: money(required),
    excess: money(excess),
    minimumTransfer: money(minimumTransfer),
    margin,
    manufacturedPayments: manufacturedPayments(t, date),
  };
}
