/** Shared types for the credit-spread starter. Dates are ISO "YYYY-MM-DD".
 * Treasury, Quote and CurveDate are copied from yield-curve unchanged. */

export type Kind = "bill" | "note" | "bond";

/** A nominal Treasury, from its SecurityProto (product type 1, 2 or 3). */
export interface Treasury {
  uuid: string;
  cusip: string;
  kind: Kind;
  /** Annual coupon in percent (4.625 means 4 5/8 %); 0 for bills. */
  coupon: number;
  issueDate: string;
  datedDate: string;
  maturityDate: string;
}

/** One FedInvest price: clean, per 100 face. */
export interface Quote {
  uuid: string;
  price: number;
}

/** Every Treasury price on one curve date. */
export interface CurveDate {
  date: string;
  quotes: Quote[];
}

/** A fixed-coupon corporate bond, from its SecurityProto (product type 8). */
export interface CorporateBond {
  uuid: string;
  isin: string;
  name: string;
  issuer: string;
  /** Annual coupon in percent (9.25). */
  coupon: number;
  datedDate: string;
  maturityDate: string;
  /** Face value of one bond (1,000). Prices are per 100. */
  faceValue: number;
}

/** One recorded close of the bond: clean, per 100 face. */
export interface BondClose {
  date: string;
  price: number;
}

/** What the credit-spread page's server load returns. */
export interface SpreadPageData {
  bond: CorporateBond | null;
  /** The bond's closes, oldest first. */
  closes: BondClose[];
  /** The Treasuries priced on those dates (the benchmarks; see README). */
  securities: Treasury[];
  /** Treasury prices on each bond close date, oldest first (empty on a FedInvest holiday). */
  dates: CurveDate[];
  error?: string;
}
