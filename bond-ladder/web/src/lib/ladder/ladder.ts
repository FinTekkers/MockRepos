/**
 * A Treasury ladder: one maturity per year, bought at FedInvest prices on
 * one date.
 *
 * Inputs: the amount to invest, the first rung's year, the number of rungs,
 * and how to size them:
 * - "equal-par": the same face amount in every rung;
 * - "equal-cash": face amounts chosen so every rung year pays the same total
 *   cash (coupons of every rung still alive + the maturing principal). The
 *   pars are solved from the last rung back: rung y covers what the later
 *   rungs' coupons leave short of the target in year y.
 *
 * Choosing a rung's security: of the priced notes, bonds and bills maturing
 * in that calendar year, the one maturing closest to the ladder date's
 * anniversary in that year (25 Nov for a 25 Nov ladder, so rungs sit about
 * a year apart); ties (several issues maturing the same day) go to the
 * highest yield.
 *
 * Money: face is bought in $100 multiples (TreasuryDirect's minimum and
 * increment), rounded down, so a little cash is left over. Cost is face ×
 * dirty price (clean + accrued); settlement is the price date.
 *
 * Ladder yield: the IRR of −cost on the price date and every coupon and
 * principal on its date, semiannually compounded with t = actual days / 365
 * (the yield-curve starter's convention), so it compares with Treasury
 * yields.
 *
 * Extend here: reinvesting matured rungs (a rolling ladder), TIPS rungs,
 * taxes (state-tax-free Treasury income), a target monthly income, bid/ask
 * or broker fees, or a cap on the rung count when a year has no maturity.
 */
import { accruedInterest, couponSchedule, solve, yieldToMaturity } from "../curve/bond";
import { daysBetween } from "../curve/dates";
import { pricedOn, type Priced } from "../curve/select";
import type { Quote, Treasury } from "../curve/types";

export type Sizing = "equal-par" | "equal-cash";

export interface LadderInput {
  /** Dollars to invest. */
  amount: number;
  /** Calendar year of the first rung. */
  startYear: number;
  /** One rung per year: startYear … startYear + rungs − 1. */
  rungs: number;
  sizing: Sizing;
}

export interface Rung {
  year: number;
  security: Treasury;
  clean: number;
  accrued: number;
  /** Per 100 face. */
  dirty: number;
  ytm: number;
  /** Face amount bought, dollars ($100 multiples). */
  par: number;
  /** Dollars paid: par × dirty / 100. */
  cost: number;
}

export interface YearFlow {
  year: number;
  coupons: number;
  principal: number;
  total: number;
}

export interface Flow {
  date: string;
  amount: number;
}

export interface Ladder {
  date: string;
  input: LadderInput;
  rungs: Rung[];
  /** Every calendar year from the price date's to the last rung's. */
  years: YearFlow[];
  /** Dated cash flows, dollars, merged by date. */
  flows: Flow[];
  cost: number;
  /** amount − cost: uninvested because of $100 rounding. */
  leftover: number;
  /** IRR, semiannual (see above). */
  ladderYield: number;
}

/** Face is bought in multiples of this many dollars. */
export const PAR_INCREMENT = 100;
export const MAX_RUNGS = 30;

const year = (iso: string) => Number(iso.slice(0, 4));

/** The ladder date's anniversary in `y` (29 Feb → 28 Feb). */
export function anniversary(date: string, y: number): string {
  const md = date.slice(5) === "02-29" ? "02-28" : date.slice(5);
  return `${y}-${md}`;
}

/** The security for the rung maturing in `y`, or undefined if none matures that year. */
export function pickRung(priced: readonly Priced[], y: number, date: string): (Priced & { ytm: number }) | undefined {
  const target = anniversary(date, y);
  const inYear = priced.filter((p) => year(p.security.maturityDate) === y);
  if (!inYear.length) return undefined;
  const gap = (p: Priced) => Math.abs(daysBetween(target, p.security.maturityDate));
  const nearest = Math.min(...inYear.map(gap));
  // Yields only for the nearest maturity's issues (the tie-break).
  return inYear
    .filter((p) => gap(p) === nearest)
    .map((p) => ({ ...p, ytm: yieldToMaturity(p.security, date, p.price) }))
    .reduce((best, p) => (p.ytm > best.ytm ? p : best));
}

/** Cash per 100 face that `t` pays in calendar year `y` (coupons and principal). */
export function cashInYear(t: Treasury, date: string, y: number): number {
  return couponSchedule(t, date)
    .flows.filter((f) => year(f.date) === y)
    .reduce((s, f) => s + f.amount, 0);
}

/**
 * Relative face amounts (per unit of target cash) that pay the same total
 * in every rung year. Throws if a rung would need a negative amount.
 */
export function equalCashWeights(securities: readonly Treasury[], years: readonly number[], date: string): number[] {
  const w = new Array<number>(securities.length).fill(0);
  for (let i = securities.length - 1; i >= 0; i--) {
    const y = years[i];
    let fromLater = 0;
    for (let j = i + 1; j < securities.length; j++) fromLater += (w[j] * cashInYear(securities[j], date, y)) / 100;
    const own = cashInYear(securities[i], date, y) / 100;
    w[i] = (1 - fromLater) / own;
    if (!(w[i] > 0)) {
      throw new Error(`Equal cash flow is not possible: in ${y} the later rungs' coupons alone exceed the target`);
    }
  }
  return w;
}

/** IRR of dated flows from `date`: Σ CF / (1 + y/2)^(2t), t = days / 365. */
export function irr(flows: readonly Flow[], date: string): number {
  const f = (y: number) =>
    flows.reduce((pv, cf) => pv + cf.amount / (1 + y / 2) ** ((2 * daysBetween(date, cf.date)) / 365), 0);
  return solve(f, -0.5, 1);
}

/** Input errors, or [] when the input is usable. */
export function validate(input: LadderInput, date: string): string[] {
  const errors: string[] = [];
  const first = year(date);
  if (!(input.amount >= PAR_INCREMENT)) errors.push(`Invest at least $${PAR_INCREMENT}`);
  if (!Number.isInteger(input.rungs) || input.rungs < 1 || input.rungs > MAX_RUNGS) {
    errors.push(`Rungs must be a whole number from 1 to ${MAX_RUNGS}`);
  }
  if (!Number.isInteger(input.startYear) || input.startYear < first) {
    errors.push(`The first rung cannot be before ${first}`);
  }
  return errors;
}

/** Build the ladder on `date` from the Treasuries and their prices. Throws with a message on bad input. */
export function buildLadder(
  securities: readonly Treasury[],
  quotes: readonly Quote[],
  date: string,
  input: LadderInput
): Ladder {
  const errors = validate(input, date);
  if (errors.length) throw new Error(errors.join("; "));
  const priced = pricedOn(securities, quotes, date);
  const years = Array.from({ length: input.rungs }, (_, i) => input.startYear + i);
  const picks = years.map((y) => {
    const p = pickRung(priced, y, date);
    if (!p) throw new Error(`No priced Treasury matures in ${y}`);
    return p;
  });

  const dirty = picks.map((p) => p.price + accruedInterest(p.security, date));
  const weights =
    input.sizing === "equal-cash"
      ? equalCashWeights(picks.map((p) => p.security), years, date)
      : picks.map(() => 1);
  const unitCost = weights.reduce((s, w, i) => s + (w * dirty[i]) / 100, 0);
  const scale = input.amount / unitCost;

  const rungs: Rung[] = picks.map((p, i) => {
    const par = Math.floor((scale * weights[i]) / PAR_INCREMENT) * PAR_INCREMENT;
    return {
      year: years[i],
      security: p.security,
      clean: p.price,
      accrued: dirty[i] - p.price,
      dirty: dirty[i],
      ytm: p.ytm,
      par,
      cost: (par * dirty[i]) / 100,
    };
  });
  const cost = rungs.reduce((s, r) => s + r.cost, 0);

  // Cash flows: by date (for the IRR) and by calendar year (for the chart).
  const byDate = new Map<string, number>();
  const lastYear = years[years.length - 1];
  const yearFlows: YearFlow[] = [];
  for (let y = year(date); y <= lastYear; y++) yearFlows.push({ year: y, coupons: 0, principal: 0, total: 0 });
  for (const r of rungs) {
    for (const f of couponSchedule(r.security, date).flows) {
      const dollars = (r.par * f.amount) / 100;
      byDate.set(f.date, (byDate.get(f.date) ?? 0) + dollars);
      const yf = yearFlows[year(f.date) - year(date)];
      const principal = f.date === r.security.maturityDate ? r.par : 0;
      yf.principal += principal;
      yf.coupons += dollars - principal;
      yf.total += dollars;
    }
  }
  const flows = [...byDate.entries()]
    .map(([d, amount]) => ({ date: d, amount }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    date,
    input,
    rungs,
    years: yearFlows,
    flows,
    cost,
    leftover: input.amount - cost,
    ladderYield: cost > 0 ? irr([{ date, amount: -cost }, ...flows], date) : NaN,
  };
}
