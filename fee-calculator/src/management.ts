// Management fee: an annual rate on AUM, either accrued daily or charged
// quarterly on average or ending AUM.
//
//   daily:     each observation accrues prior NAV x rate x days / basis
//              (ACT/365 Fixed by default, or ACT/360), rounded to cents;
//              a Monday accrues three days. Accruals are summed per
//              calendar quarter, which is when they would be paid.
//   quarterly: per calendar quarter, AUM = the average of the quarter's
//              observations or the last one ("ending"); fee = AUM x rate / 4,
//              pro-rated by covered days / days in quarter when the path
//              starts or ends inside the quarter.
//
// The path's first observation is the starting point: it is the base for
// the first daily accrual and is not itself part of any quarter's average.
// Extend here: monthly charging, tiered rates by AUM, fee waivers and caps,
// fee on committed capital (private funds).
import { FeeError } from "./errors.js";
import { DAY_COUNTS, Dec, ZERO, basis, cents, days, money, parseDecimal, type DayCountName } from "./money.js";
import type { NavPoint } from "./navs.js";
import { bucketOf, dayBefore, splitPeriods } from "./periods.js";

export interface ManagementTerms {
  annualRate: Dec;
  method: "daily" | "quarterly";
  aum: "average" | "ending";
  dayCount: DayCountName;
}

export function parseManagementTerms(body: Record<string, unknown>): ManagementTerms {
  const annualRate = parseDecimal(body.annualRate, "annualRate", { min: 0, max: 1 });
  const method = body.method ?? "daily";
  if (method !== "daily" && method !== "quarterly") throw new FeeError(400, "method must be daily or quarterly");
  const aum = body.aum ?? "average";
  if (aum !== "average" && aum !== "ending") throw new FeeError(400, "aum must be average or ending");
  if (method === "daily" && body.aum !== undefined) throw new FeeError(400, "aum applies to method quarterly only");
  if (method === "quarterly" && body.dayCount !== undefined) throw new FeeError(400, "dayCount applies to method daily only");
  const dayCount = body.dayCount ?? "ACT_365_FIXED";
  if (!DAY_COUNTS.includes(dayCount as DayCountName)) throw new FeeError(400, `dayCount must be one of ${DAY_COUNTS.join(", ")}`);
  return { annualRate, method, aum, dayCount: dayCount as DayCountName };
}

export interface DailyRow {
  date: string;
  days: number;
  baseNav: string;
  fee: string;
}

export interface QuarterRow {
  quarter: string;
  start: string;
  end: string;
  observations: number;
  aum?: string;
  coveredDays?: number;
  quarterDays?: number;
  partial?: boolean;
  fee: string;
}

export interface ManagementResult {
  method: "daily" | "quarterly";
  annualRate: string;
  aum?: "average" | "ending";
  dayCount?: DayCountName;
  daily?: DailyRow[];
  quarters: QuarterRow[];
  totalFee: string;
}

export function managementFee(navs: NavPoint[], t: ManagementTerms): ManagementResult {
  const rate = t.annualRate;
  if (t.method === "daily") {
    const daily: DailyRow[] = [];
    const byQuarter = new Map<string, QuarterRow>();
    for (let i = 1; i < navs.length; i++) {
      const n = days(navs[i - 1].date, navs[i].date, t.dayCount);
      const fee = cents(navs[i - 1].nav.mul(rate).mul(n).div(basis(t.dayCount)));
      daily.push({ date: navs[i].date, days: n, baseNav: money(navs[i - 1].nav), fee: fee.toFixed(2) });
      const b = bucketOf(navs[i].date, "quarterly");
      const q = byQuarter.get(b.key) ?? { quarter: b.key, start: b.start, end: b.end, observations: 0, fee: "0.00" };
      q.observations += 1;
      q.fee = new Dec(q.fee).plus(fee).toFixed(2);
      byQuarter.set(b.key, q);
    }
    const quarters = [...byQuarter.values()];
    const total = daily.reduce((a, r) => a.plus(r.fee), ZERO);
    return { method: "daily", annualRate: rate.toString(), dayCount: t.dayCount, daily, quarters, totalFee: total.toFixed(2) };
  }

  const first = navs[0].date;
  const last = navs[navs.length - 1].date;
  const quarters = splitPeriods(navs, "quarterly").map(({ bucket, points }): QuarterRow => {
    const aum =
      t.aum === "ending" ? points[points.length - 1].nav : points.reduce((a, p) => a.plus(p.nav), ZERO).div(points.length);
    const qStartAnchor = dayBefore(bucket.start); // the previous quarter end
    const quarterDays = days(qStartAnchor, bucket.end);
    const coveredDays = days(first > qStartAnchor ? first : qStartAnchor, last < bucket.end ? last : bucket.end);
    const fee = cents(aum.mul(rate).div(4).mul(coveredDays).div(quarterDays));
    return {
      quarter: bucket.key,
      start: bucket.start,
      end: bucket.end,
      observations: points.length,
      aum: money(aum),
      coveredDays,
      quarterDays,
      partial: coveredDays < quarterDays,
      fee: fee.toFixed(2),
    };
  });
  const total = quarters.reduce((a, q) => a.plus(q.fee), ZERO);
  return { method: "quarterly", annualRate: rate.toString(), aum: t.aum, quarters, totalFee: total.toFixed(2) };
}
