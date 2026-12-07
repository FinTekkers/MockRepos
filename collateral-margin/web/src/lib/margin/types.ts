/** Shared types for the collateral-margin starter. Dates are ISO "YYYY-MM-DD"; amounts are decimal strings. */

export type Kind = "bill" | "note" | "bond";

/** A nominal Treasury, from its SecurityProto (product type TBILL, TREASURY_NOTE or TREASURY_BOND). */
export interface Treasury {
  uuid: string;
  cusip: string;
  kind: Kind;
  /** Annual coupon in percent (4.625 means 4 5/8 %); 0 for bills. */
  coupon: number;
  issueDate: string;
  maturityDate: string;
}

/** One haircut bucket: applies while remaining maturity <= maxYears. */
export interface HaircutBucket {
  maxYears: number;
  /** Fraction of market value taken off: "0.02" = 2 %. */
  haircut: string;
}

/** data/haircuts.json: buckets in increasing maxYears per product type. */
export type HaircutSchedule = Record<Kind, HaircutBucket[]>;

/** One counterparty's (illustrative) margin agreement and the collateral it has posted to us. */
export interface Agreement {
  id: string;
  name: string;
  /** Unsecured exposure we accept before asking for collateral. */
  threshold: string;
  /** Calls and returns smaller than this are not made. */
  minimumTransfer: string;
  /** Calls round up, returns round down, to a multiple of this ("0" = no rounding). */
  rounding: string;
  /** Our exposure to the counterparty on each date (illustrative). */
  exposure: Record<string, string>;
  /** Treasuries the counterparty has posted to us. */
  collateral: { cusip: string; face: string }[];
}

/** One posted Treasury, valued on a date. */
export interface PositionValue {
  cusip: string;
  kind: Kind;
  coupon: number;
  maturityDate: string;
  face: string;
  /** Clean price per 100 (FedInvest). */
  clean: string;
  accrued: string;
  dirty: string;
  marketValue: string;
  /** Remaining maturity, actual days / 365. */
  years: number;
  /** Haircut bucket label, e.g. "note 5-10y". */
  bucket: string;
  haircut: string;
  /** Market value x (1 - haircut). */
  value: string;
}

export type Action = "call" | "return" | "none";

export interface MarginCall {
  exposure: string;
  threshold: string;
  /** max(exposure - threshold, 0): the collateral value the agreement requires. */
  required: string;
  /** Collateral value after haircuts. */
  collateralValue: string;
  /** collateralValue - required: + excess, - deficit. */
  excess: string;
  action: Action;
  /** The call or return after the minimum transfer amount and rounding. */
  amount: string;
  /** Why a non-zero excess moved nothing, if it did not. */
  note?: string;
}

/** One counterparty on one date. */
export interface CounterpartyDay {
  id: string;
  name: string;
  date: string;
  minimumTransfer: string;
  rounding: string;
  positions: PositionValue[];
  marketValue: string;
  /** CUSIPs with no price on the date (valued at 0). */
  missing: string[];
  call: MarginCall;
}

/** What changed for one counterparty from the earlier date to the later one. */
export interface CounterpartyChange {
  id: string;
  from: string;
  to: string;
  exposure: string;
  marketValue: string;
  collateralValue: string;
  excess: string;
  /** Signed call/return: + call, - return; later minus earlier. */
  signedAmount: string;
}

/** What the page's server load returns. */
export interface MarginPageData {
  /** Newest first. */
  dates: string[];
  /** days[i] is every counterparty on dates[i]. */
  days: CounterpartyDay[][];
  /** Later date vs earlier date, per counterparty. */
  changes: CounterpartyChange[];
  haircuts: HaircutSchedule;
  error?: string;
}
