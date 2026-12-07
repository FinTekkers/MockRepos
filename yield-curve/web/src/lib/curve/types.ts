/** Shared types for the yield-curve starter. Dates are ISO "YYYY-MM-DD". */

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

/** What the page's server load returns. */
export interface CurvePageData {
  securities: Treasury[];
  /** Newest first. */
  dates: CurveDate[];
  error?: string;
}
