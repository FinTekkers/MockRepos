/**
 * Credit spreads of one corporate bond over the Treasury curve, per date.
 *
 * For each date with both a bond close and FedInvest Treasury prices:
 * - the Treasury curve: yield-curve's benchmarks ($lib/curve/select) and
 *   bootstrapped zero curve ($lib/curve/curve), settling on the price date;
 * - the bond's yield to maturity (30/360, semiannual; ./corporate.ts);
 * - **G-spread** = bond yield − the Treasury benchmark yields interpolated
 *   linearly at the bond's maturity (years = actual days / 365);
 * - **Z-spread** = the constant s added to every zero rate that reprices the
 *   bond's remaining cash flows to its dirty price:
 *     dirty = Σ CF_i · (1 + (z(t_i) + s)/2)^(−2 t_i);
 *   `repriced` is that sum at the solved s, so |repriced − dirty| checks it.
 * - **I-spread is out of scope**: it needs a swap curve (SOFR swaps), and
 *   FinTekkers records no swap rates.
 *
 * Simplifications: settlement is the price date for both legs (no T+1);
 * the bond yield is 30/360 while Treasury yields are actual/actual, so the
 * G-spread mixes day counts (a few hundredths of a bp here); spreads are to
 * maturity, ignoring the bond's calls.
 *
 * Extend here: I-spread and asset-swap spread once a swap curve exists,
 * option-adjusted spread for the calls, spread duration (dPV/ds), or more
 * bonds (pass a different CorporateBond and closes).
 */
import { yieldToMaturity, accruedInterest, solve } from "../curve/bond";
import { bootstrap, discountFactor, interpolate, type Node } from "../curve/curve";
import { yearsBetween } from "../curve/dates";
import { BILL_TARGETS, COUPON_TENORS, pricedOn, selectBenchmarks } from "../curve/select";
import type { BondClose, CorporateBond, CurveDate, Treasury } from "../curve/types";
import { bondAccrued, bondSchedule, bondYield } from "./corporate";

export interface TreasuryCurve {
  date: string;
  /** Benchmarks, shortest first: label, years to maturity, yield. */
  benchmarks: { label: string; cusip: string; years: number; ytm: number }[];
  /** Bootstrapped zero rates (semiannual), one node per benchmark maturity. */
  nodes: Node[];
}

/** A full benchmark set: six bills and seven coupon tenors. */
export const BENCHMARK_COUNT = BILL_TARGETS.length + COUPON_TENORS.length;

/**
 * yield-curve's benchmarks and zero curve for one date. Throws unless every
 * benchmark is priced: a partial set would quietly bend the curve.
 */
export function treasuryCurve(securities: readonly Treasury[], curveDate: CurveDate): TreasuryCurve {
  const { date } = curveDate;
  const selected = selectBenchmarks(pricedOn(securities, curveDate.quotes, date), date);
  if (selected.length < BENCHMARK_COUNT) {
    throw new Error(`Only ${selected.length} of ${BENCHMARK_COUNT} Treasury benchmarks priced on ${date}`);
  }
  const nodes = bootstrap(
    selected.map((s) => ({ security: s.security, dirty: s.price + accruedInterest(s.security, date) })),
    date
  );
  return {
    date,
    benchmarks: selected.map((s) => ({
      label: s.label,
      cusip: s.security.cusip,
      years: yearsBetween(date, s.security.maturityDate),
      ytm: yieldToMaturity(s.security, date, s.price),
    })),
    nodes,
  };
}

/** Treasury yield at `years`: the benchmark yields, linear, flat at the ends. */
export function treasuryYieldAt(curve: TreasuryCurve, years: number): number {
  return interpolate(
    curve.benchmarks.map((b) => ({ t: b.years, rate: b.ytm })),
    years
  );
}

/** PV per 100 of the bond's remaining flows on the zero curve shifted by `s`. */
export function pvWithSpread(bond: CorporateBond, nodes: readonly Node[], settle: string, s: number): number {
  return bondSchedule(bond, settle).flows.reduce((pv, cf) => {
    const t = yearsBetween(settle, cf.date);
    return pv + cf.amount * discountFactor(interpolate(nodes, t) + s, t);
  }, 0);
}

/** The Z-spread: the s with pvWithSpread(s) = dirty. */
export function zSpread(bond: CorporateBond, nodes: readonly Node[], settle: string, dirty: number): number {
  return solve((s) => pvWithSpread(bond, nodes, settle, s) - dirty, -0.05, 1);
}

export interface SpreadRow {
  date: string;
  clean: number;
  accrued: number;
  dirty: number;
  /** Bond yield to maturity. */
  ytm: number;
  /** Years to the bond's maturity (days / 365). */
  years: number;
  /** Treasury benchmark yield interpolated at the bond's maturity. */
  treasuryYield: number;
  /** Treasury zero rate at the bond's maturity. */
  zeroRate: number;
  /** Decimals (0.12 = 1,200 bp). */
  gSpread: number;
  zSpread: number;
  /** The bond's PV at the Z-spread: equals `dirty` when the solve worked. */
  repriced: number;
}

/** One date's row: the bond close against that date's Treasury curve. */
export function spreadRow(bond: CorporateBond, close: BondClose, curve: TreasuryCurve): SpreadRow {
  const date = close.date;
  const accrued = bondAccrued(bond, date);
  const dirty = close.price + accrued;
  const years = yearsBetween(date, bond.maturityDate);
  const ytm = bondYield(bond, date, close.price);
  const treasuryYield = treasuryYieldAt(curve, years);
  const z = zSpread(bond, curve.nodes, date, dirty);
  return {
    date,
    clean: close.price,
    accrued,
    dirty,
    ytm,
    years,
    treasuryYield,
    zeroRate: interpolate(curve.nodes, years),
    gSpread: ytm - treasuryYield,
    zSpread: z,
    repriced: pvWithSpread(bond, curve.nodes, date, z),
  };
}

export interface SpreadHistory {
  rows: SpreadRow[];
  /** Bond close dates without a full Treasury curve (FedInvest holidays). */
  skipped: { date: string; reason: string }[];
  curves: TreasuryCurve[];
}

/** Every bond close with a Treasury curve that day, oldest first. */
export function spreadHistory(
  bond: CorporateBond,
  closes: readonly BondClose[],
  securities: readonly Treasury[],
  dates: readonly CurveDate[]
): SpreadHistory {
  const byDate = new Map(dates.map((d) => [d.date, d]));
  const rows: SpreadRow[] = [];
  const curves: TreasuryCurve[] = [];
  const skipped: SpreadHistory["skipped"] = [];
  for (const close of [...closes].sort((a, b) => a.date.localeCompare(b.date))) {
    const day = byDate.get(close.date);
    if (!day || !day.quotes.length) {
      skipped.push({ date: close.date, reason: "no Treasury prices" });
      continue;
    }
    const selected = selectBenchmarks(pricedOn(securities, day.quotes, day.date), day.date).length;
    if (selected < BENCHMARK_COUNT) {
      skipped.push({ date: close.date, reason: `${selected} of ${BENCHMARK_COUNT} benchmarks priced` });
      continue;
    }
    const curve = treasuryCurve(securities, day);
    curves.push(curve);
    rows.push(spreadRow(bond, close, curve));
  }
  return { rows, skipped, curves };
}

/** Basis points: decimal × 10,000. */
export const toBp = (x: number) => x * 10_000;
