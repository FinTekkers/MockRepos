/** Shared types for the price-validation starter (client and server). */

/** One stored price, as the checks see it. Each value is null when unset. */
export interface Observation {
  /** UTC calendar date of the price's as_of, YYYY-MM-DD. */
  date: string;
  /** PriceProto.price: the close / end-of-day price. */
  price: number | null;
  bid: number | null;
  ask: number | null;
  /** True only on rows a synthetic scenario added or changed. */
  synthetic?: boolean;
}

/** Which days a series is expected to have a price on. */
export type CalendarName = "SIFMA" | "NYSE" | "weekdays" | "daily";

export interface SeriesMeta {
  /** Stable id, e.g. the CUSIP or ticker. */
  id: string;
  label: string;
  /** The loader the prices come from; the outage rule groups by it. */
  source: string;
  calendar: CalendarName;
}

export interface Series extends SeriesMeta {
  observations: Observation[];
  /** Set when the series could not be read. */
  error?: string;
}

/** Holiday dates (YYYY-MM-DD) per calendar; weekends are always closed
 * except on "daily". */
export type Holidays = Partial<Record<CalendarName, string[]>>;

export type Severity = "critical" | "high" | "medium" | "low";

export type Rule = "stale" | "missing" | "nonPositive" | "spike" | "bidAsk" | "duplicate" | "sourceOutage";

export interface Exception {
  rule: Rule;
  severity: Severity;
  /** The series, or for sourceOutage the source name. */
  seriesId: string;
  /** The day flagged (for a stale run: its last day). */
  date: string;
  message: string;
  /** For stale runs: the first day of the run. */
  from?: string;
  /** The value that tripped the rule, when there is one. */
  value?: number;
  /** True when the flagged row came from a synthetic scenario. */
  synthetic?: boolean;
}

export interface Thresholds {
  /** Stale: this many consecutive priced days with the same price. */
  staleDays: number;
  /** Spike: |log return| above k × the rolling σ. */
  spikeK: number;
  /** Spike: returns in the rolling σ window (the ones before the day). */
  spikeWindow: number;
  /** Outage: share of a source's series (that expect the day) missing or
   * zero, strictly above which the whole source is flagged. */
  outageShare: number;
  /** The last day the checks expect prices for (YYYY-MM-DD). */
  asOf: string;
}

/** One row of a FedInvest-style end-of-day file (synthetic case). */
export interface FeedRow {
  cusip: string;
  /** FedInvest BUY (stored as ask). 0 means not published. */
  buy: number;
  /** FedInvest SELL (stored as bid). 0 means not published. */
  sell: number;
  /** FedInvest END OF DAY (stored as price). 0 means not published. */
  endOfDay: number;
}

/** data/synthetic/*.json: a labelled synthetic feed for one source and day. */
export interface SyntheticFeed {
  synthetic: true;
  label: string;
  note: string;
  source: string;
  date: string;
  rows: FeedRow[];
}

export interface ValidationPageData {
  series: Series[];
  holidays: Holidays;
  synthetic: SyntheticFeed;
  defaults: Thresholds;
}
