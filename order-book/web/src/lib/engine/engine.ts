/**
 * A limit order book matching engine with price-time priority, for one
 * instrument.
 *
 *  - Limit orders match against the opposite side while the prices cross,
 *    then the remainder rests on the book.
 *  - Market orders match against whatever is there; any remainder is
 *    cancelled (reason "market-unfilled"), never rested.
 *  - Price priority first (highest bid, lowest ask), then time: orders at a
 *    level fill in the order they reached it (FIFO).
 *  - Every trade prints at the resting (maker) order's price.
 *  - Cancel takes an order's open quantity off the book.
 *  - Replace sets a new open quantity and/or price. Reducing the quantity at
 *    the same price keeps the order's place in the queue; a price change or
 *    a larger quantity loses it (the order goes to the back of its new
 *    level, and may trade at once if the new price crosses).
 *
 * The engine is deterministic: no clock, no randomness. Each command gets
 * the next sequence number, and the same commands always give the same
 * events, trades and book. Checked by web/src/tests/engine*.test.ts.
 *
 * Extend here: self-trade prevention (owner is carried but not checked),
 * time in force (IOC/FOK/GTD), stop orders, minimum tick and lot checks,
 * price bands and market-order protection, hidden or iceberg quantity,
 * multiple instruments (one engine per symbol), and a faster book
 * structure (sorted arrays and Array#splice are fine at demo sizes).
 */
import type {
  Bbo,
  Command,
  Depth,
  DepthLevel,
  EngineEvent,
  NewOrder,
  OrderState,
  Side,
  Trade,
} from "./types";

interface Level {
  price: number;
  /** Open order ids in time priority. */
  queue: OrderState[];
}

/** One side of the book: levels by price, prices kept best-first. */
class BookSide {
  readonly levels = new Map<number, Level>();
  /** Best first: descending for bids, ascending for asks. */
  readonly prices: number[] = [];

  constructor(readonly side: Side) {}

  /** True when `a` is a better price than `b` for this side. */
  better(a: number, b: number): boolean {
    return this.side === "buy" ? a > b : a < b;
  }

  bestLevel(): Level | undefined {
    return this.prices.length ? this.levels.get(this.prices[0]) : undefined;
  }

  add(order: OrderState): void {
    const price = order.price as number;
    let level = this.levels.get(price);
    if (!level) {
      level = { price, queue: [] };
      this.levels.set(price, level);
      // Binary search for the insert point, best first.
      let lo = 0;
      let hi = this.prices.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (this.better(this.prices[mid], price)) lo = mid + 1;
        else hi = mid;
      }
      this.prices.splice(lo, 0, price);
    }
    level.queue.push(order);
  }

  remove(order: OrderState): void {
    const price = order.price as number;
    const level = this.levels.get(price);
    if (!level) return;
    const i = level.queue.indexOf(order);
    if (i >= 0) level.queue.splice(i, 1);
    if (level.queue.length === 0) this.dropLevel(price);
  }

  dropLevel(price: number): void {
    this.levels.delete(price);
    const i = this.prices.indexOf(price);
    if (i >= 0) this.prices.splice(i, 1);
  }

  depth(n: number): DepthLevel[] {
    return this.prices.slice(0, n).map((price) => {
      const level = this.levels.get(price) as Level;
      return {
        price,
        qty: level.queue.reduce((s, o) => s + o.open, 0),
        orders: level.queue.length,
      };
    });
  }
}

const isPositiveInt = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n > 0;

export class MatchingEngine {
  private readonly bids = new BookSide("buy");
  private readonly asks = new BookSide("sell");
  private readonly orders = new Map<string, OrderState>();
  private readonly tradeLog: Trade[] = [];
  private seq = 0;

  /** Applies one command and returns the events it produced, in order. */
  apply(cmd: Command): EngineEvent[] {
    switch (cmd.op) {
      case "new":
        return this.submit(cmd.order);
      case "cancel":
        return this.cancel(cmd.id);
      case "replace":
        return this.replace(cmd.id, { price: cmd.price, qty: cmd.qty });
      default:
        return [{ type: "rejected", seq: ++this.seq, orderId: "", reason: "unknown command" }];
    }
  }

  submit(order: NewOrder): EngineEvent[] {
    const seq = ++this.seq;
    const reason = this.validate(order);
    if (reason) return [{ type: "rejected", seq, orderId: String(order?.id ?? ""), reason }];

    const state: OrderState = {
      id: order.id,
      side: order.side,
      type: order.type,
      price: order.type === "limit" ? order.price : undefined,
      owner: order.owner,
      offered: order.qty,
      filled: 0,
      open: 0,
      cancelled: 0,
      status: "open",
      prioritySeq: seq,
    };
    this.orders.set(order.id, state);
    const events: EngineEvent[] = [{ type: "accepted", seq, orderId: order.id }];
    this.enter(state, order.qty, seq, events);
    return events;
  }

  cancel(id: string): EngineEvent[] {
    const seq = ++this.seq;
    const state = this.orders.get(id);
    if (!state) return [{ type: "rejected", seq, orderId: id, reason: "unknown order" }];
    if (state.status !== "open") {
      return [{ type: "rejected", seq, orderId: id, reason: `order is ${state.status}` }];
    }
    this.side(state.side).remove(state);
    const qty = state.open;
    state.cancelled += qty;
    state.open = 0;
    state.status = "cancelled";
    return [{ type: "cancelled", seq, orderId: id, qty, reason: "user" }];
  }

  /**
   * Replace an open limit order's open quantity and/or price. `qty` is the
   * new open (leaves) quantity, not the original order size. `price`
   * defaults to the current price.
   */
  replace(id: string, change: { price?: number; qty: number }): EngineEvent[] {
    const seq = ++this.seq;
    const state = this.orders.get(id);
    if (!state) return [{ type: "rejected", seq, orderId: id, reason: "unknown order" }];
    if (state.status !== "open") {
      return [{ type: "rejected", seq, orderId: id, reason: `order is ${state.status}` }];
    }
    const price = change.price ?? (state.price as number);
    if (!isPositiveInt(change.qty)) {
      return [{ type: "rejected", seq, orderId: id, reason: "qty must be a positive integer" }];
    }
    if (!isPositiveInt(price)) {
      return [{ type: "rejected", seq, orderId: id, reason: "price must be a positive integer (ticks)" }];
    }
    const book = this.side(state.side);

    if (price === state.price && change.qty <= state.open) {
      // Same price, same or smaller size: keeps time priority.
      const cut = state.open - change.qty;
      state.open = change.qty;
      state.cancelled += cut;
      return [{ type: "replaced", seq, orderId: id, price, open: state.open, keptPriority: true }];
    }

    // New price or larger size: off the book, then back in as a fresh
    // aggressor at the back of the queue.
    book.remove(state);
    state.cancelled += state.open;
    state.open = 0;
    state.price = price;
    state.offered += change.qty;
    state.prioritySeq = seq;
    const events: EngineEvent[] = [
      { type: "replaced", seq, orderId: id, price, open: change.qty, keptPriority: false },
    ];
    this.enter(state, change.qty, seq, events);
    return events;
  }

  /** Match `qty` of `taker` against the opposite side, then rest or cancel the rest. */
  private enter(taker: OrderState, qty: number, seq: number, events: EngineEvent[]): void {
    const opposite = this.side(taker.side === "buy" ? "sell" : "buy");
    let remaining = qty;

    while (remaining > 0) {
      const level = opposite.bestLevel();
      if (!level) break;
      if (taker.type === "limit") {
        const limit = taker.price as number;
        const crosses = taker.side === "buy" ? level.price <= limit : level.price >= limit;
        if (!crosses) break;
      }
      while (remaining > 0 && level.queue.length > 0) {
        const maker = level.queue[0];
        const fill = Math.min(remaining, maker.open);
        remaining -= fill;
        maker.open -= fill;
        maker.filled += fill;
        taker.filled += fill;
        const trade: Trade = {
          tradeId: this.tradeLog.length + 1,
          seq,
          price: level.price,
          qty: fill,
          buyOrderId: taker.side === "buy" ? taker.id : maker.id,
          sellOrderId: taker.side === "sell" ? taker.id : maker.id,
          makerOrderId: maker.id,
          takerOrderId: taker.id,
          aggressor: taker.side,
        };
        this.tradeLog.push(trade);
        events.push({ type: "trade", seq, trade });
        if (maker.open === 0) {
          maker.status = "filled";
          level.queue.shift();
        }
      }
      if (level.queue.length === 0) opposite.dropLevel(level.price);
    }

    if (remaining === 0) {
      taker.status = "filled";
    } else if (taker.type === "market") {
      taker.cancelled += remaining;
      taker.status = "cancelled";
      events.push({ type: "cancelled", seq, orderId: taker.id, qty: remaining, reason: "market-unfilled" });
    } else {
      taker.open = remaining;
      taker.status = "open";
      this.side(taker.side).add(taker);
      events.push({
        type: "rested",
        seq,
        orderId: taker.id,
        side: taker.side,
        price: taker.price as number,
        open: remaining,
      });
    }
  }

  private validate(order: NewOrder): string | null {
    if (!order || typeof order !== "object") return "order must be an object";
    if (typeof order.id !== "string" || order.id.trim() === "") return "id is required";
    if (this.orders.has(order.id)) return `duplicate order id ${order.id}`;
    if (order.side !== "buy" && order.side !== "sell") return "side must be buy or sell";
    if (order.type !== "limit" && order.type !== "market") return "type must be limit or market";
    if (!isPositiveInt(order.qty)) return "qty must be a positive integer";
    if (order.type === "limit" && !isPositiveInt(order.price)) {
      return "limit orders need a price: a positive integer (ticks)";
    }
    if (order.type === "market" && order.price !== undefined) {
      return "market orders take no price";
    }
    return null;
  }

  private side(side: Side): BookSide {
    return side === "buy" ? this.bids : this.asks;
  }

  // ---- Read side -------------------------------------------------------

  bbo(): Bbo {
    const b = this.bids.depth(1)[0];
    const a = this.asks.depth(1)[0];
    const bid = b ? { price: b.price, qty: b.qty } : null;
    const ask = a ? { price: a.price, qty: a.qty } : null;
    return {
      bid,
      ask,
      spread: bid && ask ? ask.price - bid.price : null,
      mid: bid && ask ? (ask.price + bid.price) / 2 : null,
    };
  }

  /** Aggregated depth, `levels` per side, best first. */
  depth(levels = 10): Depth {
    return { bids: this.bids.depth(levels), asks: this.asks.depth(levels) };
  }

  /** All trades so far, oldest first. */
  trades(): readonly Trade[] {
    return this.tradeLog;
  }

  order(id: string): Readonly<OrderState> | undefined {
    return this.orders.get(id);
  }

  allOrders(): Readonly<OrderState>[] {
    return [...this.orders.values()];
  }

  /** Open orders, best price first then time priority, per side. */
  openOrders(side: Side): Readonly<OrderState>[] {
    const book = this.side(side);
    return book.prices.flatMap((p) => (book.levels.get(p) as Level).queue);
  }

  /** The last sequence number used. */
  lastSeq(): number {
    return this.seq;
  }

  /**
   * A plain-data picture of the book, queue order included, for
   * determinism checks: [price, [[orderId, open], ...]] per level.
   */
  snapshot(): { bids: [number, [string, number][]][]; asks: [number, [string, number][]][] } {
    const dump = (s: BookSide) =>
      s.prices.map(
        (p) =>
          [p, (s.levels.get(p) as Level).queue.map((o) => [o.id, o.open] as [string, number])] as [
            number,
            [string, number][],
          ],
      );
    return { bids: dump(this.bids), asks: dump(this.asks) };
  }
}

/** Runs commands through a fresh engine; returns the engine and every event. */
export function replay(commands: readonly Command[]): { engine: MatchingEngine; events: EngineEvent[] } {
  const engine = new MatchingEngine();
  const events: EngineEvent[] = [];
  for (const cmd of commands) events.push(...engine.apply(cmd));
  return { engine, events };
}
