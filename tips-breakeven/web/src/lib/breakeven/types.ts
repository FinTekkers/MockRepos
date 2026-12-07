/**
 * Plain data shared by the server load, the starter logic and the page.
 * Dates are ISO "YYYY-MM-DD" strings throughout; rates and yields are in
 * percent (2.5 = 2.5% a year); prices are per 100 of face.
 */

/** One daily (or monthly) value of a price series, oldest first. */
export interface Close {
  date: string;
  close: number;
}

export type BondKind = "TIPS" | "NOTE" | "BOND";

/** A fixed-coupon Treasury as the page needs it (from SecurityProto). */
export interface Bond {
  cusip: string;
  kind: BondKind;
  /** Annual coupon, percent (semiannual payments). */
  coupon: number;
  maturity: string;
  /** First accrual date; null when the record has none. */
  datedDate: string | null;
  /** TIPS only: the reference CPI on the dated date (TipsExtension.base_cpi). */
  baseCpi?: number;
}

/** A Bond with its FedInvest clean price on the price date. */
export interface PricedBond extends Bond {
  /** FedInvest end-of-day clean price. For TIPS this is the real
   * (unadjusted) price, before the index ratio. */
  price: number;
}

/** What the server load hands the page. */
export interface BreakevenPageData {
  /** The FedInvest price date the page uses. */
  priceDate: string;
  /** Settlement date for yields and the index ratio. */
  settlement: string;
  tips: PricedBond[];
  nominals: PricedBond[];
  /** CPI-U NSA monthly levels, date = first of the month. */
  cpi: Close[];
  /** Securities found but without a price on priceDate. */
  unpriced: { tips: number; nominals: number };
  /** Read failures, by section; empty when all reads worked. */
  errors: string[];
}
