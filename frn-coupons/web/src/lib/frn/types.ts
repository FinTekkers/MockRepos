/**
 * Shared shapes for the FRN starter. Dates are ISO calendar dates
 * ("YYYY-MM-DD"), treated as plain days: no times, no time zones. Rates are
 * DECIMALS (0.0425 = 4.25%) inside the logic; the recorded data is in
 * percent and is divided by 100 once, in the server load.
 */

/** One daily close / fixing: the date it is stamped with and the value. */
export interface Close {
  date: string;
  close: number;
}

/** One 13-week bill auction: its date and the high discount rate. */
export interface Fixing {
  /** Auction date (usually a Monday; Tuesday after a Monday holiday). */
  date: string;
  /** High discount rate, decimal (e.g. 0.0372 for 3.72%). */
  discountRate: number;
}

/** A Treasury FRN, from its recorded SecurityProto (product type
 * TREASURY_FRN). */
export interface Frn {
  cusip: string;
  /** Interest starts accruing on the dated date. */
  datedDate: string;
  issueDate: string;
  maturityDate: string;
  /** Spread over the index fixed at the first auction, decimal (0.00159). */
  spread: number;
  /** Face value of one unit in the record (1,000). */
  faceValue: number;
}

/** The page's server load result (src/lib/server/frn.ts). */
export interface FrnPageData {
  frns: Frn[];
  fixings: Fixing[];
  /** Read errors, per FRN CUSIP or for the index series. */
  errors: string[];
  /** The latest recorded auction date: the page's default "as of". */
  latestFixing: string | null;
}
