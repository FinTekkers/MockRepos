// Performance fee with a high-water mark, an optional hurdle (hard or soft),
// an optional catch-up and a crystallisation frequency.
//
// The NAV path is total fund NAV, net of management fee and GROSS of
// performance fee, with no capital flows. Once a fee is crystallised the
// fund is smaller, so later NAVs are scaled: net_t = net_(t-1) x gross_t /
// gross_(t-1), i.e. the fund earns the path's returns on what is left.
//
// For each crystallisation period (calendar month / quarter / half / year;
// the first observation is the start):
//   HWM            the high-water mark: the starting NAV (or highWaterMark),
//                  then the NAV after the last fee crystallised. It is never
//                  reset: after a loss year the fund must first recover the
//                  loss before any fee is due.
//   profit P       = NAV before fee - HWM (no fee if <= 0)
//   hurdle H       = HWM x hurdle rate x days in period / 365 (simple, ACT/365)
//   fee            none:  rate x P
//                  hard:  rate x max(0, P - H)            (fee only on the excess)
//                  soft:  0 if P <= H, else rate x P      (fee on all profit once beaten)
//                  soft + catch-up c: 0 if P <= H, else min(rate x P, c x (P - H))
//                         (the manager takes c of the profit above the hurdle
//                         until it has caught up to rate x P; c = 1 is a full
//                         catch-up, and c must be above rate)
//   crystallise    fee rounded to cents leaves the fund; HWM moves to the NAV
//                  after the fee if a fee was paid, and stays put otherwise.
// Inside a period the fee is accrued at each observation with the same
// formula, the hurdle pro-rated to that date, and reversed if NAV falls.
//
// Out of scope: equalisation and series accounting. With subscriptions and
// redemptions between crystallisations a single fund-level HWM charges some
// investors for gains they did not get (free ride / overcharge); funds fix
// this with equalisation credits, depreciation deposits or a new unit series
// per subscription. This starter assumes no flows.
// Extend here: equalisation or series, a hurdle on an index (SOFR + x%),
// compounding hurdles, HWM resets, clawbacks, fee caps.
import { FeeError } from "./errors.js";
import { Dec, ZERO, cents, days, money, parseDecimal, type Dec as D } from "./money.js";
import type { NavPoint } from "./navs.js";
import { FREQUENCIES, splitPeriods, type Frequency } from "./periods.js";

export interface PerformanceTerms {
  rate: D;
  crystallisation: Frequency;
  hurdle: { type: "hard" | "soft"; rate: D } | null;
  catchUp: D | null;
  highWaterMark: D | null;
}

export const EQUALISATION_NOTE =
  "Single fund-level series with no capital flows. Equalisation and series accounting (needed when investors subscribe or redeem between crystallisations) are out of scope.";

export function parsePerformanceTerms(body: Record<string, unknown>): PerformanceTerms {
  const rate = parseDecimal(body.rate, "rate", { min: 0, max: 1 });
  const crystallisation = (body.crystallisation ?? "annual") as Frequency;
  if (!FREQUENCIES.includes(crystallisation)) throw new FeeError(400, `crystallisation must be one of ${FREQUENCIES.join(", ")}`);
  let hurdle: PerformanceTerms["hurdle"] = null;
  if (body.hurdle !== undefined && body.hurdle !== null) {
    const h = body.hurdle as Record<string, unknown>;
    if (typeof h !== "object" || (h.type !== "hard" && h.type !== "soft")) throw new FeeError(400, "hurdle must be { type: hard | soft, rate }");
    hurdle = { type: h.type, rate: parseDecimal(h.rate, "hurdle.rate", { min: 0, max: 1 }) };
  }
  let catchUp: D | null = null;
  if (body.catchUp !== undefined && body.catchUp !== null) {
    if (hurdle?.type !== "soft") throw new FeeError(400, "catchUp needs a soft hurdle");
    catchUp = parseDecimal(body.catchUp, "catchUp", { min: 0, max: 1, minExclusive: true });
    if (catchUp.lte(rate)) throw new FeeError(400, "catchUp must be above rate, or the manager never catches up");
  }
  const highWaterMark = body.highWaterMark === undefined || body.highWaterMark === null ? null : parseDecimal(body.highWaterMark, "highWaterMark", { min: 0, minExclusive: true });
  return { rate, crystallisation, hurdle, catchUp, highWaterMark };
}

export interface FeeBreakdown {
  profit: D;
  hurdleAmount: D;
  fee: D;
  reason: string;
}

/** The fee on `nav` against `hwm` with hurdle amount `hurdleAmount` (unrounded). */
export function feeOn(nav: D, hwm: D, hurdleAmount: D, t: PerformanceTerms): FeeBreakdown {
  const profit = nav.minus(hwm);
  const out = (fee: D, reason: string) => ({ profit, hurdleAmount, fee, reason });
  if (profit.lte(0)) return out(ZERO, "at or below the high-water mark");
  if (!t.hurdle) return out(t.rate.mul(profit), "rate x profit over the high-water mark");
  const excess = profit.minus(hurdleAmount);
  if (excess.lte(0)) return out(ZERO, "hurdle not beaten");
  if (t.hurdle.type === "hard") return out(t.rate.mul(excess), "hard hurdle: rate x profit above the hurdle");
  const full = t.rate.mul(profit);
  if (!t.catchUp) return out(full, "soft hurdle beaten: rate x all profit");
  const caught = t.catchUp.mul(excess);
  return caught.lt(full) ? out(caught, "soft hurdle, in catch-up: catchUp x profit above the hurdle") : out(full, "soft hurdle, caught up: rate x all profit");
}

export interface AccrualRow {
  date: string;
  grossNav: string;
  navBeforeFee: string;
  accruedFee: string;
  navAfterAccrual: string;
}

export interface PeriodRow {
  period: string;
  start: string;
  end: string;
  days: number;
  startNav: string;
  highWaterMark: string;
  hurdleAmount: string;
  hurdleNav: string;
  navBeforeFee: string;
  profitOverHwm: string;
  fee: string;
  reason: string;
  endNav: string;
  highWaterMarkAfter: string;
  accruals: AccrualRow[];
}

export interface PerformanceResult {
  rate: string;
  crystallisation: Frequency;
  hurdle: { type: "hard" | "soft"; rate: string } | null;
  catchUp: string | null;
  initialHighWaterMark: string;
  periods: PeriodRow[];
  totalFee: string;
  finalNav: string;
  finalHighWaterMark: string;
  notes: string[];
}

export function performanceFee(navs: NavPoint[], t: PerformanceTerms): PerformanceResult {
  let net = navs[0].nav;
  let gross = navs[0].nav;
  let hwm = t.highWaterMark ?? navs[0].nav;
  const initialHwm = hwm;
  let total = ZERO;
  const hurdleOver = (from: string, to: string, base: D) =>
    t.hurdle ? base.mul(t.hurdle.rate).mul(days(from, to)).div(365) : ZERO;

  const periods = splitPeriods(navs, t.crystallisation).map(({ bucket, from, points }): PeriodRow => {
    const startNav = net;
    const hwmStart = hwm;
    const accruals: AccrualRow[] = [];
    let last: FeeBreakdown = { profit: ZERO, hurdleAmount: ZERO, fee: ZERO, reason: "" };
    for (const p of points) {
      net = net.mul(p.nav).div(gross);
      gross = p.nav;
      last = feeOn(net, hwmStart, hurdleOver(from.date, p.date, hwmStart), t);
      accruals.push({ date: p.date, grossNav: money(p.nav), navBeforeFee: money(net), accruedFee: money(last.fee), navAfterAccrual: money(net.minus(cents(last.fee))) });
    }
    const end = points[points.length - 1].date;
    const fee = cents(last.fee);
    const navBefore = net;
    net = net.minus(fee);
    if (fee.gt(0)) hwm = net;
    total = total.plus(fee);
    return {
      period: bucket.key,
      start: from.date,
      end,
      days: days(from.date, end),
      startNav: money(startNav),
      highWaterMark: money(hwmStart),
      hurdleAmount: money(last.hurdleAmount),
      hurdleNav: money(hwmStart.plus(last.hurdleAmount)),
      navBeforeFee: money(navBefore),
      profitOverHwm: money(last.profit),
      fee: fee.toFixed(2),
      reason: last.reason,
      endNav: money(net),
      highWaterMarkAfter: money(hwm),
      accruals,
    };
  });
  return {
    rate: t.rate.toString(),
    crystallisation: t.crystallisation,
    hurdle: t.hurdle ? { type: t.hurdle.type, rate: t.hurdle.rate.toString() } : null,
    catchUp: t.catchUp ? t.catchUp.toString() : null,
    initialHighWaterMark: money(initialHwm),
    periods,
    totalFee: total.toFixed(2),
    finalNav: money(net),
    finalHighWaterMark: money(hwm),
    notes: [EQUALISATION_NOTE],
  };
}
