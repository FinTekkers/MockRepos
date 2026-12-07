/**
 * data/recon-config.json: the two portfolios, the recorded as-of dates,
 * the maturity window both searches use, and the tolerances. The server
 * load reads it ($lib/server/recon-load.ts); so does the recorder.
 *
 * Extend here: more portfolios (another trader book, a second custodian)
 * are more entries in `portfolios`; the mock answers only what was recorded.
 */
import type { Tolerance } from "./reconcile";

/** Which date a portfolio's positions are cut on: trading systems book on
 * trade date, custodians report settled positions. */
export type Basis = "TRADE_DATE" | "SETTLEMENT_DATE";

export interface PortfolioConfig {
  /** PORTFOLIO_NAME the search filters on. */
  name: string;
  /** What the page calls it. */
  label: string;
  role: "trader" | "custodian";
  basis: Basis;
  /** Recorder only: the ledger portfolio this view was recorded from. */
  recordedFrom?: string;
}

export interface ReconConfig {
  portfolios: PortfolioConfig[];
  /** ISO dates, newest first; the first is the default. */
  asOfs: string[];
  /** Both searches filter MATURITY_DATE on or before this ISO date. */
  maturityOnOrBefore: string;
  tolerance: Tolerance;
}
