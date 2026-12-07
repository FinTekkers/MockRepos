// Shared types for the ETF look-through starter.

/** One daily close, oldest first in every list. `date` is YYYY-MM-DD (UTC). */
export interface Close {
  date: string;
  close: number;
}

/** One ticker's recorded closes, or why they could not be read. */
export interface TickerHistory {
  ticker: string;
  closes: Close[];
  error?: string;
}

/** One line of a fund's published holdings. `weight` is a fraction of the
 * fund (SSGA publishes percent; 8.005296 % → 0.08005296). */
export interface Holding {
  ticker: string;
  name: string;
  sector: string;
  weight: number;
  shares: number;
}

/** A fund's holdings on one date, largest weight first. */
export interface Snapshot {
  fund: string;
  asOf: string;
  holdings: Holding[];
}

/** An account position: `quantity` units of `ticker`. */
export interface Position {
  ticker: string;
  quantity: number;
}

/** A position at a price. */
export interface ValuedPosition extends Position {
  price: number;
  value: number;
}

/** The account's exposure to one underlying name: held directly, through
 * funds (fund value × the name's weight), and the two together. `share` is
 * `total` over the account's value. */
export interface Exposure {
  ticker: string;
  name: string;
  sector: string;
  direct: number;
  viaFunds: number;
  total: number;
  share: number;
}

export interface SectorExposure {
  sector: string;
  value: number;
  share: number;
}

export interface Concentration {
  n: number;
  top: Exposure[];
  /** The top n names' share of the account. */
  share: number;
  /** Herfindahl-Hirschman index over every security's share (0..1). */
  hhi: number;
  /** 1 / HHI: how many equal positions would be as concentrated. */
  effectiveN: number;
}

/** A name held directly that the fund also holds. */
export interface OverlapLine {
  ticker: string;
  name: string;
  direct: number;
  viaFund: number;
  total: number;
  /** Look-through share of the account. */
  accountWeight: number;
  /** Weight in the fund. */
  fundWeight: number;
  /** accountWeight − fundWeight: over (+) or under (−) the fund. */
  active: number;
}

export interface Overlap {
  fund: string;
  lines: OverlapLine[];
  /** Σ over every name of min(account weight, fund weight): 1 means the
   * account looks exactly like the fund, 0 means nothing in common. */
  overlap: number;
  /** Direct holdings' value that is also inside the fund (doubled up). */
  doubledUp: number;
}

export type ChangeKind = "added" | "removed" | "shares changed" | "price drift";

export interface WeightChange {
  ticker: string;
  name: string;
  before: number;
  after: number;
  /** after − before, in basis points of the fund. */
  deltaBp: number;
  sharesBefore: number;
  sharesAfter: number;
  kind: ChangeKind;
}

export interface WeightChanges {
  from: string;
  to: string;
  changes: WeightChange[];
  added: string[];
  removed: string[];
  /** Names whose share count changed beyond the fund-wide ratio (index or
   * corporate events). */
  sharesChanged: number;
  /** Median shares-after / shares-before: the fund's creations (> 1) or
   * redemptions (< 1) between the dates. */
  fundFlow: number;
  /** Half the sum of |Δweight|: the fraction of the fund that moved. */
  turnover: number;
}

/** What the page gets from its server load. */
export interface LookthroughPageData {
  accountLabel: string;
  valuationDate: string;
  positions: ValuedPosition[];
  accountValue: number;
  exposures: Exposure[];
  sectors: SectorExposure[];
  concentration: Concentration;
  overlap: Overlap;
  changes: WeightChanges | null;
  holdingsDates: string[];
  weightSum: number;
  errors: string[];
}
