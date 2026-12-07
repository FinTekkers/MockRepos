/**
 * Breakeven inflation by TIPS maturity:
 *
 *   breakeven = nominal yield at the TIPS maturity − TIPS real yield
 *
 * 1. Every note and bond: yield from its FedInvest clean price (yield.ts).
 * 2. The nominal curve: one point per maturity date (the mean yield when
 *    several securities share it), linear in time between neighbours, flat
 *    beyond the ends (flagged).
 * 3. Every TIPS: real yield from its real clean price; index ratio for the
 *    settlement date (cpi.ts) to show the inflation-adjusted price and
 *    accrued interest.
 *
 * This is the plain difference of two bond-equivalent yields, not the Fisher
 * form (1 + n) / (1 + r) − 1, and it ignores the TIPS deflation floor, the
 * liquidity gap between TIPS and nominals and the 3-month indexation lag.
 *
 * Extend here: a fitted curve (Nelson–Siegel–Svensson) or on-the-run
 * nominals only, Fisher breakevens, or zero-coupon (par-to-zero) curves.
 */
import { accruedInterest, yieldFromCleanPrice } from "./yield";
import { cpiByMonth, indexRatio, referenceCpi, type ReferenceCpi } from "./cpi";
import { daysBetween, yearsBetween } from "./dates";
import type { Close, PricedBond } from "./types";

export interface NominalPoint {
  maturity: string;
  /** Percent; the mean when several securities mature that day. */
  yield: number;
  cusips: string[];
}

export interface CurveRead {
  yield: number;
  /** The nominal points used: one (exact or flat) or two (interpolated). */
  from: NominalPoint[];
  how: "exact" | "interpolated" | "extrapolated";
}

export interface BreakevenRow {
  cusip: string;
  coupon: number;
  maturity: string;
  years: number;
  /** FedInvest real clean price. */
  price: number;
  indexRatio: number;
  /** clean × index ratio: the inflation-adjusted clean price. */
  adjustedPrice: number;
  /** Real accrued × index ratio, per 100 original face. */
  adjustedAccrued: number;
  realYield: number;
  nominalYield: number;
  nominalHow: CurveRead["how"];
  nominalFrom: string[];
  /** Percent. */
  breakeven: number;
}

export interface BreakevenResult {
  settlement: string;
  referenceCpi: ReferenceCpi | null;
  rows: BreakevenRow[];
  curve: NominalPoint[];
  /** Bonds skipped, with why (e.g. no yield, missing base CPI). */
  skipped: { cusip: string; reason: string }[];
}

/** Yield of every nominal, merged to one point per maturity date. */
export function nominalCurve(
  nominals: PricedBond[],
  settle: string,
  skipped: BreakevenResult["skipped"] = []
): NominalPoint[] {
  const byDate = new Map<string, { sum: number; cusips: string[] }>();
  for (const b of nominals) {
    if (daysBetween(settle, b.maturity) <= 0) continue;
    let y: number;
    try {
      y = yieldFromCleanPrice(b, settle, b.price);
    } catch (e) {
      skipped.push({ cusip: b.cusip, reason: e instanceof Error ? e.message : String(e) });
      continue;
    }
    const slot = byDate.get(b.maturity) ?? { sum: 0, cusips: [] };
    slot.sum += y;
    slot.cusips.push(b.cusip);
    byDate.set(b.maturity, slot);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([maturity, s]) => ({ maturity, yield: s.sum / s.cusips.length, cusips: s.cusips }));
}

/** The curve's yield on `date`: exact, linear between neighbours, or flat. */
export function readCurve(curve: NominalPoint[], date: string): CurveRead {
  if (!curve.length) throw new Error("The nominal curve is empty");
  const i = curve.findIndex((p) => p.maturity >= date);
  if (i === -1) {
    const last = curve[curve.length - 1];
    return { yield: last.yield, from: [last], how: "extrapolated" };
  }
  if (curve[i].maturity === date) return { yield: curve[i].yield, from: [curve[i]], how: "exact" };
  if (i === 0) return { yield: curve[0].yield, from: [curve[0]], how: "extrapolated" };
  const a = curve[i - 1];
  const b = curve[i];
  const t = daysBetween(a.maturity, date) / daysBetween(a.maturity, b.maturity);
  return { yield: a.yield + t * (b.yield - a.yield), from: [a, b], how: "interpolated" };
}

export function buildBreakevens(input: {
  tips: PricedBond[];
  nominals: PricedBond[];
  cpi: Close[];
  settlement: string;
}): BreakevenResult {
  const { settlement } = input;
  const skipped: BreakevenResult["skipped"] = [];
  const curve = nominalCurve(input.nominals, settlement, skipped);
  let ref: ReferenceCpi | null = null;
  let refError: string | null = null;
  try {
    ref = referenceCpi(settlement, cpiByMonth(input.cpi));
  } catch (e) {
    refError = e instanceof Error ? e.message : String(e);
  }
  const rows: BreakevenRow[] = [];
  for (const b of input.tips) {
    if (daysBetween(settlement, b.maturity) <= 0) continue;
    if (!ref) {
      skipped.push({ cusip: b.cusip, reason: refError ?? "no reference CPI" });
      continue;
    }
    if (!curve.length) {
      skipped.push({ cusip: b.cusip, reason: "no nominal curve" });
      continue;
    }
    try {
      const ir = indexRatio(ref.value, b.baseCpi ?? NaN);
      const real = yieldFromCleanPrice(b, settlement, b.price);
      const nominal = readCurve(curve, b.maturity);
      rows.push({
        cusip: b.cusip,
        coupon: b.coupon,
        maturity: b.maturity,
        years: yearsBetween(settlement, b.maturity),
        price: b.price,
        indexRatio: ir,
        adjustedPrice: b.price * ir,
        adjustedAccrued: accruedInterest(b, settlement) * ir,
        realYield: real,
        nominalYield: nominal.yield,
        nominalHow: nominal.how,
        nominalFrom: nominal.from.flatMap((p) => p.cusips),
        breakeven: nominal.yield - real,
      });
    } catch (e) {
      skipped.push({ cusip: b.cusip, reason: e instanceof Error ? e.message : String(e) });
    }
  }
  rows.sort((a, b) => a.maturity.localeCompare(b.maturity));
  return { settlement, referenceCpi: ref, rows, curve, skipped };
}
