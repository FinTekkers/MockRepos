/**
 * The starter logic: value a counterparty's posted Treasuries after
 * haircuts and work out the margin call or return under its agreement.
 * Plain functions; amounts are decimal.js, rounded to cents half-up, and
 * leave as decimal strings.
 *
 * - Market value = (clean + accrued) / 100 x face, to cents.
 * - Haircut: data/haircuts.json, by product type (bill / note / bond) and
 *   remaining maturity (actual days / 365 from the valuation date): the
 *   first bucket whose maxYears is >= the remaining maturity. A security
 *   outside every bucket is ineligible (100 % haircut).
 * - Collateral value = market value x (1 - haircut), to cents, per position.
 * - Required = max(exposure - threshold, 0) (the credit support amount).
 * - Excess = collateral value - required.
 * - A deficit is a call (delivery amount), an excess a return. Either is
 *   made only if it is at least the minimum transfer amount; then a call is
 *   rounded UP and a return rounded DOWN to the rounding unit (ISDA CSA
 *   style, so rounding never leaves us under-collateralised).
 *
 * Extend here: independent amounts, eligibility by counterparty, a
 * concentration limit per issue, cash collateral, carrying a settled call
 * into the next day's pool (the starter keeps the pool fixed across dates),
 * dispute handling and two-way (bilateral) exposure.
 */
import { accruedPer100, Dec } from "./bond";
import { daysBetween } from "./dates";
import type {
  Action,
  Agreement,
  CounterpartyChange,
  CounterpartyDay,
  HaircutSchedule,
  MarginCall,
  PositionValue,
  Treasury,
} from "./types";

const cents = (x: Dec) => x.toDecimalPlaces(2, Dec.ROUND_HALF_UP);
const money = (x: Dec) => cents(x).toFixed(2);

/** Remaining maturity in years: actual days / 365. */
export function remainingYears(date: string, maturity: string): number {
  return daysBetween(date, maturity) / 365;
}

/** The haircut for a product type and remaining maturity, or null if ineligible. */
export function haircutFor(
  schedule: HaircutSchedule,
  kind: Treasury["kind"],
  years: number
): { haircut: Dec; bucket: string } | null {
  let lower = 0;
  for (const b of schedule[kind] ?? []) {
    if (years <= b.maxYears) return { haircut: new Dec(b.haircut), bucket: `${kind} ${lower}-${b.maxYears}y` };
    lower = b.maxYears;
  }
  return null;
}

/** One posted Treasury on `date` at `clean` per 100. */
export function valuePosition(
  t: Treasury,
  face: string,
  clean: string,
  date: string,
  schedule: HaircutSchedule
): PositionValue {
  const accrued = accruedPer100(t, date);
  const dirty = new Dec(clean).plus(accrued);
  const marketValue = cents(dirty.div(100).mul(face));
  const years = remainingYears(date, t.maturityDate);
  const h = haircutFor(schedule, t.kind, years);
  const haircut = h ? h.haircut : new Dec(1);
  return {
    cusip: t.cusip,
    kind: t.kind,
    coupon: t.coupon,
    maturityDate: t.maturityDate,
    face: new Dec(face).toFixed(2),
    clean,
    accrued: accrued.toFixed(6),
    dirty: dirty.toFixed(6),
    marketValue: marketValue.toFixed(2),
    years,
    bucket: h ? h.bucket : "ineligible",
    haircut: haircut.toString(),
    value: money(marketValue.mul(new Dec(1).minus(haircut))),
  };
}

/** `x` rounded up (call) or down (return) to a multiple of `unit`; unchanged for unit 0. */
export function roundTo(x: Dec, unit: Dec, up: boolean): Dec {
  if (unit.isZero()) return x;
  return x.div(unit).toDecimalPlaces(0, up ? Dec.ROUND_CEIL : Dec.ROUND_FLOOR).mul(unit);
}

export interface Terms {
  exposure: string;
  threshold: string;
  minimumTransfer: string;
  rounding: string;
}

/** The call or return for a collateral value under an agreement's terms. */
export function marginCall(terms: Terms, collateralValue: Dec): MarginCall {
  const exposure = new Dec(terms.exposure);
  const required = Dec.max(exposure.minus(terms.threshold), 0);
  const excess = cents(collateralValue).minus(cents(required));
  const mta = new Dec(terms.minimumTransfer);
  let action: Action = "none";
  let amount = new Dec(0);
  let note: string | undefined;
  if (!excess.isZero()) {
    if (excess.abs().lt(mta)) {
      note = "below the minimum transfer amount";
    } else {
      action = excess.isNeg() ? "call" : "return";
      amount = roundTo(excess.abs(), new Dec(terms.rounding), action === "call");
    }
  }
  return {
    exposure: money(exposure),
    threshold: money(new Dec(terms.threshold)),
    required: money(required),
    collateralValue: money(collateralValue),
    excess: money(excess),
    action,
    amount: money(amount),
    ...(note ? { note } : {}),
  };
}

/**
 * One counterparty on `date`: its posted Treasuries valued at that day's
 * clean prices (by uuid), then the margin call. A position with no price is
 * listed in `missing` and counts as 0.
 */
export function evaluate(
  agreement: Agreement,
  date: string,
  byCusip: Map<string, Treasury>,
  prices: Map<string, string>,
  schedule: HaircutSchedule
): CounterpartyDay {
  const exposure = agreement.exposure[date];
  if (exposure === undefined) throw new Error(`${agreement.id}: no exposure for ${date}`);
  const positions: PositionValue[] = [];
  const missing: string[] = [];
  for (const p of agreement.collateral) {
    const t = byCusip.get(p.cusip);
    const clean = t ? prices.get(t.uuid) : undefined;
    if (!t || !clean) {
      missing.push(p.cusip);
      continue;
    }
    positions.push(valuePosition(t, p.face, clean, date, schedule));
  }
  const sum = (k: "marketValue" | "value") => positions.reduce((a, p) => a.plus(p[k]), new Dec(0));
  return {
    id: agreement.id,
    name: agreement.name,
    date,
    minimumTransfer: money(new Dec(agreement.minimumTransfer)),
    rounding: money(new Dec(agreement.rounding)),
    positions,
    marketValue: money(sum("marketValue")),
    missing,
    call: marginCall({ ...agreement, exposure }, sum("value")),
  };
}

/** + for a call, - for a return, 0 for none. */
export const signedAmount = (c: MarginCall) =>
  c.action === "call" ? new Dec(c.amount) : c.action === "return" ? new Dec(c.amount).neg() : new Dec(0);

/** What changed for a counterparty from `earlier` to `later`. */
export function compareDays(earlier: CounterpartyDay, later: CounterpartyDay): CounterpartyChange {
  const d = (a: string, b: string) => money(new Dec(b).minus(a));
  return {
    id: later.id,
    from: earlier.date,
    to: later.date,
    exposure: d(earlier.call.exposure, later.call.exposure),
    marketValue: d(earlier.marketValue, later.marketValue),
    collateralValue: d(earlier.call.collateralValue, later.call.collateralValue),
    excess: d(earlier.call.excess, later.call.excess),
    signedAmount: money(signedAmount(later.call).minus(signedAmount(earlier.call))),
  };
}
