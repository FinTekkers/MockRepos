/**
 * Types for the matching engine (./engine.ts).
 *
 * Prices are integer ticks and quantities are integer shares, so matching
 * never touches a float. ./price.ts converts ticks to and from dollar
 * strings at the edges (the page and the data file).
 */

export type Side = "buy" | "sell";
export type OrderType = "limit" | "market";

/** A new order as a client sends it. */
export interface NewOrder {
  id: string;
  side: Side;
  type: OrderType;
  /** Shares; a positive integer. */
  qty: number;
  /** Limit price in ticks; required for limit orders, absent for market orders. */
  price?: number;
  /** Free-text owner tag (the page uses "you"; the synthetic stream "synthetic"). */
  owner?: string;
}

/** The commands the engine accepts, as a stream or the page sends them. */
export type Command =
  | { op: "new"; order: NewOrder }
  | { op: "cancel"; id: string }
  | { op: "replace"; id: string; price?: number; qty: number };

export type OrderStatus = "open" | "filled" | "cancelled";

/**
 * Everything the engine knows about one order id, for its whole life.
 * Invariant (quantity conserved): offered === filled + open + cancelled.
 *  - offered: shares ever put up under this id (the original qty, plus the
 *    new qty of each replace that re-entered the book);
 *  - filled: shares traded;
 *  - open: shares resting on the book now;
 *  - cancelled: shares taken away (cancel, an unfilled market remainder,
 *    or the old open qty of a replace).
 */
export interface OrderState {
  id: string;
  side: Side;
  type: OrderType;
  price?: number;
  owner?: string;
  offered: number;
  filled: number;
  open: number;
  cancelled: number;
  status: OrderStatus;
  /** Sequence number that sets time priority (changes when priority is lost). */
  prioritySeq: number;
}

export interface Trade {
  tradeId: number;
  /** Sequence number of the command that caused the trade. */
  seq: number;
  /** The resting (maker) order's price. */
  price: number;
  qty: number;
  buyOrderId: string;
  sellOrderId: string;
  makerOrderId: string;
  takerOrderId: string;
  /** The taker's side. */
  aggressor: Side;
}

export type CancelReason = "user" | "market-unfilled" | "replaced";

export type EngineEvent =
  | { type: "accepted"; seq: number; orderId: string }
  | { type: "rejected"; seq: number; orderId: string; reason: string }
  | { type: "trade"; seq: number; trade: Trade }
  | { type: "rested"; seq: number; orderId: string; side: Side; price: number; open: number }
  | { type: "cancelled"; seq: number; orderId: string; qty: number; reason: CancelReason }
  | {
      type: "replaced";
      seq: number;
      orderId: string;
      price: number;
      open: number;
      keptPriority: boolean;
    };

/** One aggregated price level. */
export interface DepthLevel {
  price: number;
  qty: number;
  orders: number;
}

export interface Depth {
  bids: DepthLevel[];
  asks: DepthLevel[];
}

export interface Quote {
  price: number;
  qty: number;
}

/** Best bid and offer. spread and mid are in ticks (mid may be x.5). */
export interface Bbo {
  bid: Quote | null;
  ask: Quote | null;
  spread: number | null;
  mid: number | null;
}
