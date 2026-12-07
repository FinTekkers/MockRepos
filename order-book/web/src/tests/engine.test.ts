// The matching engine on small, hand-worked books. Prices are ticks
// (10010 = $100.10). Each expected trade below was worked out by hand from
// the price-time rules in $lib/engine/engine.ts.
import { describe, expect, test } from "vitest";
import { MatchingEngine } from "$lib/engine/engine";
import type { EngineEvent, NewOrder } from "$lib/engine/types";

const lim = (id: string, side: "buy" | "sell", price: number, qty: number): NewOrder => ({
  id,
  side,
  type: "limit",
  price,
  qty,
});
const mkt = (id: string, side: "buy" | "sell", qty: number): NewOrder => ({ id, side, type: "market", qty });
const trades = (events: EngineEvent[]) =>
  events.flatMap((e) => (e.type === "trade" ? [[e.trade.makerOrderId, e.trade.price, e.trade.qty]] : []));

function bookWithAsks(): MatchingEngine {
  const e = new MatchingEngine();
  e.submit(lim("A1", "sell", 10010, 300));
  e.submit(lim("A2", "sell", 10010, 200));
  e.submit(lim("A3", "sell", 10012, 500));
  e.submit(lim("B1", "buy", 10005, 400));
  return e;
}

describe("resting and the BBO", () => {
  test("an empty book has no BBO", () => {
    expect(new MatchingEngine().bbo()).toEqual({ bid: null, ask: null, spread: null, mid: null });
  });

  test("a non-crossing limit order rests and sets the BBO", () => {
    const e = new MatchingEngine();
    expect(e.submit(lim("B1", "buy", 9990, 100))).toEqual([
      { type: "accepted", seq: 1, orderId: "B1" },
      { type: "rested", seq: 1, orderId: "B1", side: "buy", price: 9990, open: 100 },
    ]);
    e.submit(lim("A1", "sell", 10011, 200));
    expect(e.bbo()).toEqual({
      bid: { price: 9990, qty: 100 },
      ask: { price: 10011, qty: 200 },
      spread: 21,
      mid: 10000.5,
    });
    expect(e.trades()).toHaveLength(0);
  });

  test("depth aggregates orders per level, best first, and honours the level count", () => {
    const e = bookWithAsks();
    e.submit(lim("B2", "buy", 10004, 100));
    e.submit(lim("B3", "buy", 10005, 50));
    expect(e.depth()).toEqual({
      bids: [
        { price: 10005, qty: 450, orders: 2 },
        { price: 10004, qty: 100, orders: 1 },
      ],
      asks: [
        { price: 10010, qty: 500, orders: 2 },
        { price: 10012, qty: 500, orders: 1 },
      ],
    });
    expect(e.depth(1).asks).toEqual([{ price: 10010, qty: 500, orders: 2 }]);
  });
});

describe("matching", () => {
  test("a crossing buy sweeps levels in price-time order and rests the remainder (worked example)", () => {
    // Asks: 100.10 x300 (A1), 100.10 x200 (A2), 100.12 x500 (A3).
    // Buy 600 limit 100.11: 300 @ 100.10 from A1, 200 @ 100.10 from A2
    // (A3 at 100.12 is above the limit), then 100 rests at 100.11.
    const e = bookWithAsks();
    const ev = e.submit(lim("T", "buy", 10011, 600));
    expect(trades(ev)).toEqual([
      ["A1", 10010, 300],
      ["A2", 10010, 200],
    ]);
    expect(ev.at(-1)).toEqual({ type: "rested", seq: 5, orderId: "T", side: "buy", price: 10011, open: 100 });
    expect(e.bbo()).toMatchObject({
      bid: { price: 10011, qty: 100 },
      ask: { price: 10012, qty: 500 },
      spread: 1,
    });
    expect(e.order("T")).toMatchObject({ offered: 600, filled: 500, open: 100, status: "open" });
    expect(e.order("A1")?.status).toBe("filled");
  });

  test("trades print at the maker's price, not the taker's limit", () => {
    const e = bookWithAsks();
    const ev = e.submit(lim("T", "buy", 10050, 100));
    expect(trades(ev)).toEqual([["A1", 10010, 100]]);
  });

  test("a better price fills before an earlier order at a worse price", () => {
    const e = new MatchingEngine();
    e.submit(lim("B1", "buy", 10000, 100));
    e.submit(lim("B2", "buy", 10002, 100));
    const ev = e.submit(lim("S", "sell", 9990, 150));
    expect(trades(ev)).toEqual([
      ["B2", 10002, 100],
      ["B1", 10000, 50],
    ]);
  });

  test("at one price, the earlier order fills first (FIFO)", () => {
    const e = new MatchingEngine();
    for (const id of ["B1", "B2", "B3"]) e.submit(lim(id, "buy", 10000, 100));
    expect(trades(e.submit(lim("S", "sell", 10000, 250)))).toEqual([
      ["B1", 10000, 100],
      ["B2", 10000, 100],
      ["B3", 10000, 50],
    ]);
    expect(e.openOrders("buy").map((o) => [o.id, o.open])).toEqual([["B3", 50]]);
  });

  test("a partly filled maker keeps its place at the front", () => {
    const e = new MatchingEngine();
    e.submit(lim("B1", "buy", 10000, 300));
    e.submit(lim("B2", "buy", 10000, 100));
    e.submit(lim("S1", "sell", 10000, 100));
    expect(trades(e.submit(lim("S2", "sell", 10000, 100)))).toEqual([["B1", 10000, 100]]);
  });

  test("a limit that just touches the opposite best trades; one tick short rests", () => {
    const e = bookWithAsks();
    expect(trades(e.submit(lim("T1", "buy", 10009, 100)))).toEqual([]);
    expect(trades(e.submit(lim("T2", "buy", 10010, 100)))).toEqual([["A1", 10010, 100]]);
  });

  test("the trade print names buyer, seller, maker, taker and aggressor", () => {
    const e = bookWithAsks();
    e.submit(lim("S", "sell", 10005, 100));
    expect(e.trades()[0]).toEqual({
      tradeId: 1,
      seq: 5,
      price: 10005,
      qty: 100,
      buyOrderId: "B1",
      sellOrderId: "S",
      makerOrderId: "B1",
      takerOrderId: "S",
      aggressor: "sell",
    });
  });

  test("trade ids run 1, 2, 3, ... across commands", () => {
    const e = bookWithAsks();
    e.submit(lim("T1", "buy", 10010, 400));
    e.submit(mkt("T2", "buy", 200));
    // T1: A1 300, A2 100; T2: A2 100, A3 100.
    expect(e.trades().map((t) => [t.tradeId, t.takerOrderId, t.makerOrderId])).toEqual([
      [1, "T1", "A1"],
      [2, "T1", "A2"],
      [3, "T2", "A2"],
      [4, "T2", "A3"],
    ]);
  });
});

describe("market orders", () => {
  test("fill across levels at each maker's price", () => {
    const e = bookWithAsks();
    const ev = e.submit(mkt("M", "buy", 700));
    expect(trades(ev)).toEqual([
      ["A1", 10010, 300],
      ["A2", 10010, 200],
      ["A3", 10012, 200],
    ]);
    expect(e.order("M")).toMatchObject({ filled: 700, open: 0, status: "filled" });
    // VWAP by hand: (500 x 100.10 + 200 x 100.12) / 700 = 100.1057...
    const t = e.trades();
    const vwap = t.reduce((s, x) => s + x.price * x.qty, 0) / t.reduce((s, x) => s + x.qty, 0);
    expect(vwap).toBeCloseTo(10010.5714, 3);
  });

  test("a remainder beyond the book is cancelled, never rested", () => {
    const e = bookWithAsks();
    const ev = e.submit(mkt("M", "buy", 1200));
    expect(ev.at(-1)).toEqual({
      type: "cancelled",
      seq: 5,
      orderId: "M",
      qty: 200,
      reason: "market-unfilled",
    });
    expect(e.order("M")).toMatchObject({
      offered: 1200,
      filled: 1000,
      open: 0,
      cancelled: 200,
      status: "cancelled",
    });
    expect(e.depth().asks).toEqual([]);
    expect(e.bbo().bid?.price).toBe(10005);
  });

  test("into an empty side: accepted, then all cancelled", () => {
    const e = new MatchingEngine();
    expect(e.submit(mkt("M", "sell", 100))).toEqual([
      { type: "accepted", seq: 1, orderId: "M" },
      { type: "cancelled", seq: 1, orderId: "M", qty: 100, reason: "market-unfilled" },
    ]);
  });
});

describe("cancel", () => {
  test("takes the open quantity off and drops an empty level", () => {
    const e = bookWithAsks();
    expect(e.cancel("A3")).toEqual([{ type: "cancelled", seq: 5, orderId: "A3", qty: 500, reason: "user" }]);
    expect(e.depth().asks.map((l) => l.price)).toEqual([10010]);
    expect(e.order("A3")).toMatchObject({ open: 0, cancelled: 500, status: "cancelled" });
  });

  test("a partly filled order cancels only what is left", () => {
    const e = bookWithAsks();
    e.submit(mkt("M", "buy", 100));
    expect(e.cancel("A1")[0]).toMatchObject({ qty: 200 });
    expect(e.order("A1")).toMatchObject({ offered: 300, filled: 100, cancelled: 200 });
  });

  test("rejects unknown, filled and already-cancelled orders", () => {
    const e = bookWithAsks();
    e.submit(mkt("M", "buy", 300));
    expect(e.cancel("nope")[0]).toMatchObject({ type: "rejected", reason: "unknown order" });
    expect(e.cancel("A1")[0]).toMatchObject({ type: "rejected", reason: "order is filled" });
    e.cancel("A2");
    expect(e.cancel("A2")[0]).toMatchObject({ type: "rejected", reason: "order is cancelled" });
  });
});

describe("replace", () => {
  test("a smaller size at the same price keeps time priority", () => {
    const e = new MatchingEngine();
    e.submit(lim("B1", "buy", 10000, 300));
    e.submit(lim("B2", "buy", 10000, 300));
    expect(e.replace("B1", { qty: 100 })).toEqual([
      { type: "replaced", seq: 3, orderId: "B1", price: 10000, open: 100, keptPriority: true },
    ]);
    expect(trades(e.submit(lim("S", "sell", 10000, 150)))).toEqual([
      ["B1", 10000, 100],
      ["B2", 10000, 50],
    ]);
    expect(e.order("B1")).toMatchObject({ offered: 300, filled: 100, cancelled: 200, status: "filled" });
  });

  test("a larger size loses time priority", () => {
    const e = new MatchingEngine();
    e.submit(lim("B1", "buy", 10000, 100));
    e.submit(lim("B2", "buy", 10000, 100));
    expect(e.replace("B1", { qty: 200 })[0]).toMatchObject({ keptPriority: false, open: 200 });
    expect(e.openOrders("buy").map((o) => o.id)).toEqual(["B2", "B1"]);
    expect(e.order("B1")).toMatchObject({ offered: 300, cancelled: 100, open: 200 });
  });

  test("a new price that crosses trades at once", () => {
    const e = bookWithAsks();
    const ev = e.replace("B1", { price: 10010, qty: 400 });
    expect(ev[0]).toMatchObject({ type: "replaced", keptPriority: false, price: 10010 });
    expect(trades(ev)).toEqual([
      ["A1", 10010, 300],
      ["A2", 10010, 100],
    ]);
    expect(e.order("B1")).toMatchObject({ status: "filled", filled: 400, offered: 800, cancelled: 400 });
    expect(e.bbo().bid).toBeNull();
  });

  test("moving the price back to the same level still loses priority", () => {
    const e = new MatchingEngine();
    e.submit(lim("A1", "sell", 10010, 100));
    e.submit(lim("A2", "sell", 10010, 100));
    e.replace("A1", { price: 10011, qty: 100 });
    e.replace("A1", { price: 10010, qty: 100 });
    expect(e.openOrders("sell").map((o) => o.id)).toEqual(["A2", "A1"]);
  });

  test("rejects bad sizes, bad prices and orders that are not open", () => {
    const e = bookWithAsks();
    expect(e.replace("A1", { qty: 0 })[0]).toMatchObject({
      type: "rejected",
      reason: "qty must be a positive integer",
    });
    expect(e.replace("A1", { qty: 10.5 })[0]).toMatchObject({ type: "rejected" });
    expect(e.replace("A1", { qty: 100, price: -1 })[0]).toMatchObject({ type: "rejected" });
    expect(e.replace("zz", { qty: 100 })[0]).toMatchObject({ reason: "unknown order" });
    e.cancel("A1");
    expect(e.replace("A1", { qty: 100 })[0]).toMatchObject({ reason: "order is cancelled" });
    expect(e.order("A2")?.open).toBe(200);
  });
});

describe("validation", () => {
  test.each([
    [{ id: "", side: "buy", type: "limit", price: 1, qty: 1 }, "id is required"],
    [{ id: "X", side: "hold", type: "limit", price: 1, qty: 1 }, "side must be buy or sell"],
    [{ id: "X", side: "buy", type: "stop", price: 1, qty: 1 }, "type must be limit or market"],
    [{ id: "X", side: "buy", type: "limit", price: 1, qty: 0 }, "qty must be a positive integer"],
    [{ id: "X", side: "buy", type: "limit", price: 1, qty: 1.5 }, "qty must be a positive integer"],
    [
      { id: "X", side: "buy", type: "limit", qty: 1 },
      "limit orders need a price: a positive integer (ticks)",
    ],
    [
      { id: "X", side: "buy", type: "limit", price: 100.5, qty: 1 },
      "limit orders need a price: a positive integer (ticks)",
    ],
    [{ id: "X", side: "buy", type: "market", price: 100, qty: 1 }, "market orders take no price"],
  ])("rejects %o", (order, reason) => {
    const e = new MatchingEngine();
    expect(e.submit(order as NewOrder)).toEqual([{ type: "rejected", seq: 1, orderId: order.id, reason }]);
    expect(e.allOrders()).toHaveLength(0);
  });

  test("rejects a duplicate id, even after the first order is done", () => {
    const e = bookWithAsks();
    e.cancel("A3");
    expect(e.submit(lim("A3", "sell", 10020, 100))[0]).toMatchObject({
      type: "rejected",
      reason: "duplicate order id A3",
    });
  });

  test("a rejected command still uses a sequence number", () => {
    const e = new MatchingEngine();
    e.submit(lim("X", "buy", 0, 1));
    expect(e.submit(lim("Y", "buy", 1, 1))[0]).toMatchObject({ seq: 2 });
  });
});
