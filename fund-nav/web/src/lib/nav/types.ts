// The JSON shapes the page works with: data/fund.json, data/orders.json and
// the recorded closes (decoded from data/prices/*.jsonl by the server load).
// Every amount, rate and price is a decimal string; dates are YYYY-MM-DD.

export interface EquityHolding {
  kind: "equity";
  id: string; // exchange ticker
  name: string;
  shares: string;
}

/** A fixed-coupon Treasury note or bond, priced clean per 100 face. Semiannual coupons. */
export interface BondHolding {
  kind: "bond";
  id: string; // CUSIP
  name: string;
  face: string;
  coupon: string; // annual rate as a decimal fraction (0.04375)
  maturity: string;
}

export type Holding = EquityHolding | BondHolding;

export interface SwingTerms {
  /** Swing when |net flow| / NAV is strictly above this (0.02 = 2%). */
  threshold: string;
  /** The price moves by this fraction (0.0025 = 25 bp): up on net inflow, down on net outflow. */
  factor: string;
}

export interface FundSpec {
  name: string;
  currency: string;
  inception: string;
  initialUnits: string;
  initialCash: string;
  holdings: Holding[];
  fees: {
    /** Annual management fee rate, accrued daily ACT/365 on the previous day's post-dealing NAV. */
    managementRate: string;
    /** Fixed annual administration fee, accrued daily ACT/365. */
    adminFeeAnnual: string;
  };
  dealing: { cutoff: string; timeZone: string };
  swing: SwingTerms;
}

export interface Order {
  id: string;
  investor: string;
  type: "subscription" | "redemption";
  /** Subscriptions: cash amount. */
  amount?: string;
  /** Redemptions: units to redeem. */
  units?: string;
  /** Local time at the fund, YYYY-MM-DDTHH:MM. */
  receivedAt: string;
}

export interface Close {
  date: string;
  price: string;
}

/** Recorded closes by holding id (ticker or CUSIP), oldest first. */
export type Closes = Record<string, Close[]>;

export interface FundPageData {
  fund: FundSpec;
  orders: Order[];
  closes: Closes;
  errors: string[];
}
