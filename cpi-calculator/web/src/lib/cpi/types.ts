/**
 * Plain data shared by the server load, the starter logic and the page.
 */

/** One value of a price series as closes.ts returns it, oldest first. */
export interface Close {
  date: string;
  close: number;
}

/** One month's CPI-U NSA index level (1982–84 = 100). */
export interface CpiMonth {
  /** "YYYY-MM". */
  month: string;
  index: number;
}

/** What the server load hands the page. */
export interface CpiPageData {
  /** BLS series id, CUUR0000SA0. */
  seriesId: string;
  /** Every recorded month, oldest first, one entry per month. */
  months: CpiMonth[];
  /** Months inside the range with no reading, e.g. ["2025-10"]. */
  gaps: string[];
  /** The read failure, if any; months is then empty. */
  error?: string;
}
