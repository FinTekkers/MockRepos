/**
 * The page's view model: one curve date in, every number the page shows
 * out; and the change between two dates in basis points.
 *
 * Extend here: more tenors, a spread of each security to the curve
 * (rich/cheap), or key-rate durations off the zero curve.
 */
import { accruedInterest, billDiscountRate, yieldToMaturity } from "./bond";
import { bootstrap, forwardRate, interpolate, parYield, sample, type Node, type Point } from "./curve";
import { daysBetween, yearsBetween } from "./dates";
import { pricedOn, selectBenchmarks } from "./select";
import type { CurveDate, Kind, Treasury } from "./types";

export const TENORS = [
  { label: "3M", t: 0.25 },
  { label: "6M", t: 0.5 },
  { label: "1Y", t: 1 },
  { label: "2Y", t: 2 },
  { label: "3Y", t: 3 },
  { label: "5Y", t: 5 },
  { label: "7Y", t: 7 },
  { label: "10Y", t: 10 },
  { label: "20Y", t: 20 },
  { label: "30Y", t: 30 },
] as const;

export interface SecurityRow {
  uuid: string;
  cusip: string;
  kind: Kind;
  coupon: number;
  maturityDate: string;
  /** Years to maturity on the curve's axis (days / 365). */
  years: number;
  clean: number;
  accrued: number;
  dirty: number;
  /** Street yield (notes, bonds) or bond-equivalent yield (bills). */
  ytm: number;
  /** Bills only: the bank discount rate. */
  discount?: number;
  /** Set on the curve's benchmarks: "1M" … "30Y". */
  benchmark?: string;
}

export interface TenorRow {
  label: string;
  t: number;
  zero: number;
  par: number;
  forward: number;
  /** The benchmark yields, linearly interpolated at t. */
  yield: number;
}

export interface Curve {
  date: string;
  /** Benchmarks, shortest first. */
  benchmarks: SecurityRow[];
  /** Every security with a usable price, shortest first. */
  securities: SecurityRow[];
  nodes: Node[];
  tenors: TenorRow[];
  /** Sampled for the chart, 0.25-year steps (forward: start dates). */
  lines: { zero: Point[]; par: Point[]; forward: Point[] };
}

export function securityRow(t: Treasury, clean: number, date: string, benchmark?: string): SecurityRow {
  const accrued = accruedInterest(t, date);
  const days = daysBetween(date, t.maturityDate);
  return {
    uuid: t.uuid,
    cusip: t.cusip,
    kind: t.kind,
    coupon: t.coupon,
    maturityDate: t.maturityDate,
    years: yearsBetween(date, t.maturityDate),
    clean,
    accrued,
    dirty: clean + accrued,
    ytm: yieldToMaturity(t, date, clean),
    ...(t.kind === "bill" ? { discount: billDiscountRate(clean, days) } : {}),
    ...(benchmark ? { benchmark } : {}),
  };
}

export function buildCurve(securities: readonly Treasury[], curveDate: CurveDate): Curve {
  const { date } = curveDate;
  const priced = pricedOn(securities, curveDate.quotes, date);
  const selected = selectBenchmarks(priced, date);
  if (selected.length < 2) throw new Error(`Too few benchmarks on ${date} to build a curve`);
  const label = new Map(selected.map((s) => [s.security.uuid, s.label]));
  const rows = priced.map((p) => securityRow(p.security, p.price, date, label.get(p.security.uuid)));
  const benchmarks = rows.filter((r) => r.benchmark);
  const nodes = bootstrap(
    selected.map((s) => ({ security: s.security, dirty: rows.find((r) => r.uuid === s.security.uuid)!.dirty })),
    date
  );
  const yieldNodes = benchmarks.map((b) => ({ t: b.years, rate: b.ytm }));
  const end = Math.max(30, Math.ceil(nodes[nodes.length - 1].t));
  return {
    date,
    benchmarks,
    securities: rows,
    nodes,
    tenors: TENORS.map(({ label, t }) => ({
      label,
      t,
      zero: interpolate(nodes, t),
      par: parYield(nodes, t),
      forward: forwardRate(nodes, t),
      yield: interpolate(yieldNodes, t),
    })),
    lines: {
      zero: sample((t) => interpolate(nodes, t), 0.25, end),
      par: sample((t) => parYield(nodes, t), 0.25, end),
      forward: sample((t) => forwardRate(nodes, t), 0, end - 1),
    },
  };
}

/** Basis points: (a − b) × 10,000. */
export const bp = (a: number, b: number) => (a - b) * 10_000;

export interface CurveChange {
  from: string;
  to: string;
  tenors: { label: string; zero: number; par: number; forward: number; yield: number }[];
  /** Yield change per security priced on both dates, by uuid. */
  securities: Record<string, number>;
}

/** The change from `before` to `after`, in basis points. */
export function compareCurves(after: Curve, before: Curve): CurveChange {
  const prior = new Map(before.securities.map((s) => [s.uuid, s.ytm]));
  const securities: Record<string, number> = {};
  for (const s of after.securities) {
    const y = prior.get(s.uuid);
    if (y !== undefined) securities[s.uuid] = bp(s.ytm, y);
  }
  return {
    from: before.date,
    to: after.date,
    tenors: after.tenors.map((a, i) => {
      const b = before.tenors[i];
      return {
        label: a.label,
        zero: bp(a.zero, b.zero),
        par: bp(a.par, b.par),
        forward: bp(a.forward, b.forward),
        yield: bp(a.yield, b.yield),
      };
    }),
    securities,
  };
}
