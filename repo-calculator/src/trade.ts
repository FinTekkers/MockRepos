// Repo trade terms: the shape of data/trades.json entries and of POST
// /repo/quote and /repo/mtm bodies, and the one validator all go through.
//
// ledger-models has no repo product type, so the terms are plain JSON here.
// Extend here: when ledger-models grows a repo/financing model, parse its
// proto into RepoTrade instead.
import type { DateTime } from "luxon";
import type { Collateral, Kind } from "./collateral.js";
import { iso, parseDate } from "./dates.js";
import { RepoError } from "./errors.js";
import { Dec } from "./money.js";

/** repo: we sell the collateral and borrow cash. reverse: we buy it and lend cash. */
export type Direction = "repo" | "reverse";

/** An open repo's rate from `date` on, until the next fixing. */
export interface RateFixing {
  date: DateTime;
  rate: Dec;
}

/** How the start cash is cut from the collateral's market value: exactly one of the two. */
export type Margin = { kind: "haircut"; haircut: Dec } | { kind: "initialMargin"; ratio: Dec };

export interface RepoTrade {
  id: string;
  name: string;
  direction: Direction;
  collateral: Collateral;
  /** Clean price per 100 face on the start date. */
  cleanPrice: Dec;
  startDate: DateTime;
  /** Term repo: the repurchase date. Absent for an open repo. */
  endDate?: DateTime;
  /** Term repo: the fixed annual rate (0.0392 = 3.92 %), ACT/360. */
  repoRate?: Dec;
  /** Open repo: the daily re-rate schedule; the first fixing is on or before startDate. */
  rateFixings?: RateFixing[];
  margin: Margin;
  notes?: string;
}

type Raw = Record<string, unknown>;

export function decimal(raw: Raw, field: string, opts: { positive?: boolean; min?: number; max?: number } = {}): Dec {
  const v = raw[field];
  if (typeof v !== "string" && typeof v !== "number") {
    throw new RepoError(400, `${field} is required, as a decimal string or number`);
  }
  let d: Dec;
  try {
    d = new Dec(v);
  } catch {
    throw new RepoError(400, `${field} is not a number: ${JSON.stringify(v)}`);
  }
  if (!d.isFinite()) throw new RepoError(400, `${field} must be finite`);
  if (opts.positive && d.lte(0)) throw new RepoError(400, `${field} must be greater than 0`);
  if (opts.min !== undefined && d.lt(opts.min)) throw new RepoError(400, `${field} must be at least ${opts.min}`);
  if (opts.max !== undefined && d.gt(opts.max)) throw new RepoError(400, `${field} must be at most ${opts.max}`);
  return d;
}

function oneOf<T extends string>(raw: Raw, field: string, allowed: readonly T[]): T {
  const v = raw[field];
  if (typeof v !== "string" || !allowed.includes(v as T)) {
    throw new RepoError(400, `${field} must be one of ${allowed.join(", ")}`);
  }
  return v as T;
}

const has = (raw: Raw, field: string) => raw[field] !== undefined && raw[field] !== null && raw[field] !== "";

function object(v: unknown, field: string): Raw {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new RepoError(400, `${field} must be an object`);
  return v as Raw;
}

function parseCollateral(v: unknown): Collateral {
  const raw = object(v, "collateral");
  const kind = oneOf<Kind>(raw, "kind", ["bill", "note", "bond"]);
  const cusip = raw.cusip;
  if (typeof cusip !== "string" || !/^[0-9A-Z]{9}$/.test(cusip)) {
    throw new RepoError(400, "collateral.cusip must be a 9-character CUSIP");
  }
  const coupon = kind === "bill" ? new Dec(0) : decimal(raw, "coupon", { min: 0, max: 20 });
  return {
    cusip,
    kind,
    coupon,
    maturityDate: parseDate(raw.maturityDate, "collateral.maturityDate"),
    face: decimal(raw, "face", { positive: true }),
  };
}

function parseFixings(v: unknown): RateFixing[] {
  if (!Array.isArray(v) || v.length === 0) throw new RepoError(400, "rateFixings must be a non-empty list of { date, rate }");
  const out = v.map((f, i) => {
    const raw = object(f, `rateFixings[${i}]`);
    return { date: parseDate(raw.date, `rateFixings[${i}].date`), rate: decimal(raw, "rate", { min: -0.05, max: 1 }) };
  });
  for (let i = 1; i < out.length; i++) {
    if (out[i].date <= out[i - 1].date) throw new RepoError(400, "rateFixings dates must be in increasing order");
  }
  return out;
}

/**
 * Validates raw terms (a data-file entry or a request body). `defaultId`
 * fills a missing id (request bodies); pass "" to make id required.
 */
export function parseTrade(input: unknown, defaultId = "adhoc"): RepoTrade {
  const raw = object(input, "trade");
  const id = raw.id ?? defaultId;
  if (typeof id !== "string" || id === "") throw new RepoError(400, "id is required");
  const direction = oneOf<Direction>(raw, "direction", ["repo", "reverse"]);
  const collateral = parseCollateral(raw.collateral);
  const cleanPrice = decimal(raw, "cleanPrice", { positive: true, max: 1000 });
  const startDate = parseDate(raw.startDate, "startDate");
  if (startDate >= collateral.maturityDate) throw new RepoError(400, "startDate must be before collateral.maturityDate");

  const open = !has(raw, "endDate");
  let endDate: DateTime | undefined;
  let repoRate: Dec | undefined;
  let rateFixings: RateFixing[] | undefined;
  if (open) {
    if (has(raw, "repoRate")) throw new RepoError(400, "an open repo (no endDate) takes rateFixings, not repoRate");
    rateFixings = parseFixings(raw.rateFixings);
    if (rateFixings[0].date > startDate) throw new RepoError(400, "the first rate fixing must be on or before startDate");
  } else {
    if (has(raw, "rateFixings")) throw new RepoError(400, "a term repo takes repoRate, not rateFixings");
    endDate = parseDate(raw.endDate, "endDate");
    if (endDate <= startDate) throw new RepoError(400, "endDate must be after startDate");
    if (endDate > collateral.maturityDate) throw new RepoError(400, "endDate must be on or before collateral.maturityDate");
    repoRate = decimal(raw, "repoRate", { min: -0.05, max: 1 });
  }

  const hasHaircut = has(raw, "haircut");
  const hasIm = has(raw, "initialMargin");
  if (hasHaircut === hasIm) throw new RepoError(400, "give exactly one of haircut (0.02 = 2%) or initialMargin (1.02 = 102%)");
  const margin: Margin = hasHaircut
    ? { kind: "haircut", haircut: decimal(raw, "haircut", { min: 0, max: 0.99 }) }
    : { kind: "initialMargin", ratio: decimal(raw, "initialMargin", { min: 1, max: 10 }) };

  return {
    id,
    name: typeof raw.name === "string" ? raw.name : id,
    direction,
    collateral,
    cleanPrice,
    startDate,
    endDate,
    repoRate,
    rateFixings,
    margin,
    notes: typeof raw.notes === "string" ? raw.notes : undefined,
  };
}

/** The trade as JSON (decimal strings, ISO dates), as the API echoes it. */
export function tradeJson(t: RepoTrade) {
  return {
    id: t.id,
    name: t.name,
    direction: t.direction,
    type: t.endDate ? "term" : "open",
    collateral: {
      cusip: t.collateral.cusip,
      kind: t.collateral.kind,
      coupon: t.collateral.coupon.toString(),
      maturityDate: iso(t.collateral.maturityDate),
      face: t.collateral.face.toFixed(2),
    },
    cleanPrice: t.cleanPrice.toString(),
    startDate: iso(t.startDate),
    ...(t.endDate ? { endDate: iso(t.endDate), repoRate: t.repoRate!.toString() } : {}),
    ...(t.rateFixings ? { rateFixings: t.rateFixings.map((f) => ({ date: iso(f.date), rate: f.rate.toString() })) } : {}),
    ...(t.margin.kind === "haircut" ? { haircut: t.margin.haircut.toString() } : { initialMargin: t.margin.ratio.toString() }),
    ...(t.notes ? { notes: t.notes } : {}),
  };
}
