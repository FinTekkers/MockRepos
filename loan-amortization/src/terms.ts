// Loan terms: the shape of data/loans.json entries and of POST /loans/quote
// bodies, and the one validator both go through.
//
// FinTekkers (ledger-models) has no loan or mortgage product type yet, so
// the terms are plain JSON here. Extend here: when ledger-models grows a
// loan model, parse its proto into LoanTerms instead.
import type { DateTime } from "luxon";
import { addMonths, iso, parseDate } from "./dates.js";
import { LoanError } from "./errors.js";
import { DAY_COUNTS, Dec, type DayCountName } from "./money.js";

export type LoanKind = "mortgage" | "private";
export type Amortization = "level" | "interest-only";
export type Frequency = "monthly" | "quarterly";

export const MONTHS_PER_PERIOD: Record<Frequency, number> = { monthly: 1, quarterly: 3 };

/** One prepayment-fee tier: `rate` of the principal prepaid, while the payoff date is within `withinMonths` of funding. */
export interface FeeTier {
  withinMonths: number;
  rate: Dec;
}

export interface LoanTerms {
  id: string;
  name: string;
  /**
   * mortgage: interest each period is balance x annualRate / 12 (US
   * fixed-rate convention, whatever the days in the month); always level.
   * private: interest each period is simple interest under dayCount between
   * payment dates, so it varies with the days in the period.
   */
  kind: LoanKind;
  principal: Dec;
  annualRate: Dec;
  frequency: Frequency;
  /** Number of scheduled payments. */
  termPeriods: number;
  fundingDate: DateTime;
  firstPaymentDate: DateTime;
  amortization: Amortization;
  /** Used for private-loan period interest and for every payoff accrual. */
  dayCount: DayCountName;
  /** Tiers in increasing withinMonths; the first one the payoff date falls in applies. */
  prepaymentFee: FeeTier[];
  notes?: string;
}

type Raw = Record<string, unknown>;

function decimal(raw: Raw, field: string, opts: { min?: number; positive?: boolean; max?: number }): Dec {
  const v = raw[field];
  if (typeof v !== "string" && typeof v !== "number") {
    throw new LoanError(400, `${field} is required, as a decimal string or number`);
  }
  let d: Dec;
  try {
    d = new Dec(v);
  } catch {
    throw new LoanError(400, `${field} is not a number: ${JSON.stringify(v)}`);
  }
  if (!d.isFinite()) throw new LoanError(400, `${field} must be finite`);
  if (opts.positive && d.lte(0)) throw new LoanError(400, `${field} must be greater than 0`);
  if (opts.min !== undefined && d.lt(opts.min)) throw new LoanError(400, `${field} must be at least ${opts.min}`);
  if (opts.max !== undefined && d.gt(opts.max)) throw new LoanError(400, `${field} must be at most ${opts.max}`);
  return d;
}

function oneOf<T extends string>(raw: Raw, field: string, allowed: readonly T[], fallback: T): T {
  const v = raw[field] ?? fallback;
  if (typeof v !== "string" || !allowed.includes(v as T)) {
    throw new LoanError(400, `${field} must be one of ${allowed.join(", ")}`);
  }
  return v as T;
}

function integer(raw: Raw, field: string, min: number, max: number): number {
  const v = raw[field];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new LoanError(400, `${field} must be a whole number from ${min} to ${max}`);
  }
  return v;
}

function feeTiers(raw: Raw): FeeTier[] {
  const v = raw.prepaymentFee;
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new LoanError(400, "prepaymentFee must be a list of { withinMonths, rate }");
  let last = 0;
  return v.map((t, i) => {
    if (typeof t !== "object" || t === null) throw new LoanError(400, `prepaymentFee[${i}] must be an object`);
    const tier = t as Raw;
    const withinMonths = integer(tier, "withinMonths", 1, 1200);
    if (withinMonths <= last) throw new LoanError(400, "prepaymentFee tiers must be in increasing withinMonths");
    last = withinMonths;
    return { withinMonths, rate: decimal(tier, "rate", { min: 0, max: 1 }) };
  });
}

/**
 * Validates raw JSON terms (a data/loans.json entry or a quote body) and
 * applies the defaults. Throws a 400 LoanError naming the first bad field.
 *
 * Defaults: kind "private"; frequency "monthly"; amortization "level";
 * dayCount THIRTY_360_US for mortgages, ACT_365_FIXED for private loans;
 * firstPaymentDate one period after fundingDate.
 */
export function parseTerms(input: unknown, fallbackId = "quote"): LoanTerms {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new LoanError(400, "loan terms must be a JSON object");
  }
  const raw = input as Raw;
  const kind = oneOf<LoanKind>(raw, "kind", ["mortgage", "private"], "private");
  const frequency = oneOf<Frequency>(raw, "frequency", ["monthly", "quarterly"], "monthly");
  const amortization = oneOf<Amortization>(raw, "amortization", ["level", "interest-only"], "level");
  if (kind === "mortgage" && (amortization !== "level" || frequency !== "monthly")) {
    throw new LoanError(400, "a mortgage is monthly and level-payment");
  }
  const dayCount = oneOf<DayCountName>(
    raw,
    "dayCount",
    DAY_COUNTS,
    kind === "mortgage" ? "THIRTY_360_US" : "ACT_365_FIXED"
  );
  const fundingDate = parseDate(raw.fundingDate, "fundingDate");
  const firstPaymentDate =
    raw.firstPaymentDate === undefined
      ? addMonths(fundingDate, MONTHS_PER_PERIOD[frequency])
      : parseDate(raw.firstPaymentDate, "firstPaymentDate");
  if (firstPaymentDate <= fundingDate) {
    throw new LoanError(400, "firstPaymentDate must be after fundingDate");
  }
  const id = raw.id ?? fallbackId;
  if (typeof id !== "string" || !/^[a-z0-9-]{1,64}$/.test(id)) {
    throw new LoanError(400, "id must be 1-64 characters of a-z, 0-9 and -");
  }
  const name = raw.name ?? id;
  if (typeof name !== "string") throw new LoanError(400, "name must be a string");
  return {
    id,
    name,
    kind,
    principal: decimal(raw, "principal", { positive: true, max: 1e12 }),
    annualRate: decimal(raw, "annualRate", { min: 0, max: 1 }),
    frequency,
    termPeriods: integer(raw, "termPeriods", 1, 1200),
    fundingDate,
    firstPaymentDate,
    amortization,
    dayCount,
    prepaymentFee: feeTiers(raw),
    notes: typeof raw.notes === "string" ? raw.notes : undefined,
  };
}

/** LoanTerms back to JSON: what GET /loans/:id returns. */
export function termsJson(t: LoanTerms) {
  return {
    id: t.id,
    name: t.name,
    kind: t.kind,
    principal: t.principal.toFixed(2),
    annualRate: t.annualRate.toString(),
    frequency: t.frequency,
    termPeriods: t.termPeriods,
    fundingDate: iso(t.fundingDate),
    firstPaymentDate: iso(t.firstPaymentDate),
    amortization: t.amortization,
    dayCount: t.dayCount,
    prepaymentFee: t.prepaymentFee.map((f) => ({ withinMonths: f.withinMonths, rate: f.rate.toString() })),
    ...(t.notes ? { notes: t.notes } : {}),
  };
}
