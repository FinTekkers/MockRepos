// Invariants after every command, over many seeded synthetic streams, plus
// the cross-check against the independent naive matcher (./reference.ts).
import { describe, expect, test } from "vitest";
import { MatchingEngine, replay } from "$lib/engine/engine";
import { generateStream } from "$lib/engine/stream";
import { referenceRun } from "./reference";

const SEEDS = Array.from({ length: 25 }, (_, i) => 1000 + i * 7919);

/**
 * The invariants, as a list of violations (empty when all hold). Plain
 * checks rather than expect() per item keep the per-command loop fast.
 */
function violations(e: MatchingEngine): string[] {
  const out: string[] = [];
  const bbo = e.bbo();
  // 1. Never crossed (or locked) after matching.
  if (bbo.bid && bbo.ask && bbo.bid.price >= bbo.ask.price)
    out.push(`crossed ${bbo.bid.price} >= ${bbo.ask.price}`);

  // 2. Levels sorted best first, no empty level.
  const d = e.depth(Infinity);
  for (let i = 1; i < d.bids.length; i++)
    if (d.bids[i].price >= d.bids[i - 1].price) out.push("bids out of order");
  for (let i = 1; i < d.asks.length; i++)
    if (d.asks[i].price <= d.asks[i - 1].price) out.push("asks out of order");
  for (const l of [...d.bids, ...d.asks]) if (l.qty <= 0 || l.orders <= 0) out.push(`empty level ${l.price}`);

  // 3. Quantity conserved per order; the book agrees with the order states.
  let openFromOrders = 0;
  for (const o of e.allOrders()) {
    if (o.offered !== o.filled + o.open + o.cancelled) out.push(`${o.id} not conserved`);
    if (o.open > 0 !== (o.status === "open")) out.push(`${o.id} status ${o.status} with open ${o.open}`);
    if (o.type === "market" && o.open !== 0) out.push(`market ${o.id} rested`);
    openFromOrders += o.open;
  }
  const openOnBook = [...d.bids, ...d.asks].reduce((s, l) => s + l.qty, 0);
  if (openOnBook !== openFromOrders) out.push(`book ${openOnBook} != orders ${openFromOrders}`);

  // 4. Every share traded has one buyer and one seller.
  const traded = e.trades().reduce((s, t) => s + t.qty, 0);
  for (const side of ["buy", "sell"]) {
    const filled = e
      .allOrders()
      .filter((o) => o.side === side)
      .reduce((s, o) => s + o.filled, 0);
    if (filled !== traded) out.push(`${side} filled ${filled} != traded ${traded}`);
  }
  return out;
}

describe("invariants over seeded streams", () => {
  test(`hold after every command, ${SEEDS.length} seeds x 300 commands`, () => {
    for (const seed of SEEDS) {
      const e = new MatchingEngine();
      const found: string[] = [];
      for (const [i, c] of generateStream({ seed, count: 300 }).entries()) {
        e.apply(c);
        for (const v of violations(e)) found.push(`seed ${seed} command ${i}: ${v}`);
      }
      expect(found).toEqual([]);
      expect(e.trades().length).toBeGreaterThan(20);
    }
  });

  test("the checks do catch a broken book", () => {
    const e = new MatchingEngine();
    e.submit({ id: "B", side: "buy", type: "limit", price: 100, qty: 10 });
    (e.order("B") as { filled: number }).filled = 3; // corrupt it
    expect(violations(e)).toContain("B not conserved");
  });

  test("no buyer pays above, and no seller receives below, their limit; prints are at the maker's price", () => {
    for (const seed of SEEDS.slice(0, 5)) {
      const e = new MatchingEngine();
      for (const c of generateStream({ seed, count: 400 })) {
        for (const ev of e.apply(c)) {
          if (ev.type !== "trade") continue;
          const t = ev.trade;
          const taker = e.order(t.takerOrderId)!; // its limit is the one this command used
          const maker = e.order(t.makerOrderId)!;
          expect(t.qty).toBeGreaterThan(0);
          expect(t.price).toBe(maker.price);
          if (taker.type === "limit") {
            if (t.aggressor === "buy") expect(t.price).toBeLessThanOrEqual(taker.price!);
            else expect(t.price).toBeGreaterThanOrEqual(taker.price!);
          }
        }
      }
    }
  });
});

describe("cross-check against a naive second matcher", () => {
  test("same trades and same final book, 10 seeds x 500 commands", () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const commands = generateStream({ seed, count: 500 });
      const { engine } = replay(commands);
      const ref = referenceRun(commands);
      expect(
        engine.trades().map((t) => ({ price: t.price, qty: t.qty, buy: t.buyOrderId, sell: t.sellOrderId })),
      ).toEqual(ref.trades);
      const book = [...engine.openOrders("buy"), ...engine.openOrders("sell")].map((o) => ({
        id: o.id,
        side: o.side,
        price: o.price,
        open: o.open,
      }));
      expect(book).toEqual(ref.book);
      expect(ref.trades.length).toBeGreaterThan(50);
    }
  });
});
