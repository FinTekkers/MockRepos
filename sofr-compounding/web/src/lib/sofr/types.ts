/** Shared types for the SOFR starter. Dates are ISO "YYYY-MM-DD". */

/** One recorded daily value, as closes.ts returns it (SOFR in percent). */
export interface Close {
  date: string;
  close: number;
}

/** What the page's server load returns: SOFR fixings, oldest first. */
export interface SofrPageData {
  fixings: Close[];
  error?: string;
}
