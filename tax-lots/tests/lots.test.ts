// The core (src/lots.ts) over the synthetic book. The expected figures were
// worked by hand (see the README) and cross-checked by an independent
// Python implementation.
import { describe, expect, test } from "vitest";
import { reliefOrder, replay, simulateSale, totals, valueLots, parseMethod, type Lot } from "../src/lots.js";
import { brief, d, tx, txns, book } from "./helpers.js";

const sales = (method: Parameters<typeof replay>[1], ticker: string) => brief(replay(txns, method).realized.filter((r) => r.ticker === ticker));

describe("FIFO", () => {
  test("AAPL: oldest lots first, fees in basis and proceeds", () => {
    expect(sales("FIFO", "AAPL")).toEqual([
      ["aapl-4", "aapl-1", "100", "4998.00", "long"], // 19,999.00 - 15,001.00 (100 x 150 + 1.00 fee)
      ["aapl-4", "aapl-2", "20", "399.80", "short"], // 3,999.80 (fee remainder) - 3,600.00
      ["aapl-5", "aapl-2", "30", "1500.00", "long"], // FIFO ignores the sale's specific lots
      ["aapl-5", "aapl-3", "10", "200.00", "long"],
    ]);
  });
  test("NVDA", () => {
    expect(sales("FIFO", "NVDA")).toEqual([
      ["nvda-4", "nvda-1", "30", "1500.00", "long"],
      ["nvda-4", "nvda-2", "15", "300.00", "short"],
      ["nvda-6", "nvda-2", "15", "750.00", "long"],
      ["nvda-6", "nvda-3", "5", "100.00", "long"],
    ]);
  });
  test("year totals split short and long term", () => {
    const y = (yr: string) => totals(replay(txns, "FIFO").realized.filter((r) => r.saleDate.startsWith(yr)));
    const t25 = y("2025");
    expect([t25.shortTerm.gain.toFixed(2), t25.longTerm.gain.toFixed(2), t25.total.gain.toFixed(2)]).toEqual(["-900.20", "6498.00", "5597.80"]);
    const t26 = y("2026");
    expect([t26.shortTerm.gain.toFixed(2), t26.longTerm.gain.toFixed(2), t26.total.gain.toFixed(2)]).toEqual(["0.00", "3750.00", "3750.00"]);
  });
  test("proceeds and basis of each sale add up exactly", () => {
    const { realized } = replay(txns, "FIFO");
    const aapl4 = realized.filter((r) => r.saleId === "aapl-4");
    expect(aapl4.reduce((a, r) => a.plus(r.proceeds), d(0)).toFixed(2)).toBe("23998.80"); // 120 x 200 - 1.20
    for (const r of realized) expect(r.proceeds.minus(r.basis).eq(r.gain)).toBe(true);
  });
  test("open lots after every trade", () => {
    const lots = replay(txns, "FIFO").lots.map((l) => [l.id, l.quantity.toString(), l.cost.toFixed(2)]);
    expect(lots).toEqual([
      ["aapl-3", "40", "8400.00"],
      ["msft-3", "20", "7800.00"],
      ["nvda-3", "25", "3500.00"],
      ["nvda-5", "20", "3500.00"],
    ]);
  });
});

describe("LIFO and HIFO", () => {
  test("HIFO: highest cost first, across terms", () => {
    expect(sales("HIFO", "AAPL")).toEqual([
      ["aapl-4", "aapl-3", "50", "-500.50", "short"],
      ["aapl-4", "aapl-2", "50", "999.50", "short"],
      ["aapl-4", "aapl-1", "20", "999.60", "long"], // 3,999.80 - 3,000.20 (20/100 of 15,001.00)
      ["aapl-5", "aapl-1", "40", "3199.60", "long"],
    ]);
  });
  test("LIFO: newest lot first", () => {
    expect(sales("LIFO", "NVDA").at(-1)).toEqual(["nvda-6", "nvda-5", "20", "-300.00", "short"]);
  });
  test("reliefOrder ties: same cost and date fall back to file order", () => {
    const lot = (id: string, seq: number): Lot => ({ id, ticker: "X", openDate: "2025-01-02", quantity: d(1), cost: d(10), seq });
    const ls = [lot("b", 2), lot("a", 1)];
    expect(reliefOrder("FIFO", ls).map((l) => l.id)).toEqual(["a", "b"]);
    expect(reliefOrder("LIFO", ls).map((l) => l.id)).toEqual(["b", "a"]);
    expect(reliefOrder("HIFO", ls).map((l) => l.id)).toEqual(["a", "b"]);
    // A later, cheaper lot: LIFO takes it first, HIFO takes it last.
    const cheap: Lot = { id: "c", ticker: "X", openDate: "2025-03-03", quantity: d(1), cost: d(5), seq: 3 };
    expect(reliefOrder("LIFO", [...ls, cheap]).map((l) => l.id)).toEqual(["c", "b", "a"]);
    expect(reliefOrder("HIFO", [...ls, cheap]).map((l) => l.id)).toEqual(["a", "b", "c"]);
  });
});

describe("SPECIFIC", () => {
  test("uses the sale's lots, FIFO when it names none", () => {
    const rows = replay(txns, "SPECIFIC").realized;
    expect(brief(rows.filter((r) => r.saleId === "aapl-5"))).toEqual([["aapl-5", "aapl-3", "40", "800.00", "long"]]);
    expect(brief(rows.filter((r) => r.saleId === "nvda-4"))).toEqual([
      ["nvda-4", "nvda-3", "30", "-300.00", "short"],
      ["nvda-4", "nvda-1", "15", "750.00", "long"],
    ]);
    expect(rows.find((r) => r.saleId === "aapl-4")!.selection).toBe("FIFO");
    expect(rows.find((r) => r.saleId === "aapl-5")!.selection).toBe("SPECIFIC");
  });
  test("rejects bad lot picks", () => {
    const buy = tx({ id: "b1", date: "2025-01-02", ticker: "XYZ", side: "BUY", quantity: "10", price: "10" });
    const sell = (lots: unknown) => tx({ id: "s1", date: "2025-02-03", ticker: "XYZ", side: "SELL", quantity: "5", price: "12", lots });
    expect(() => replay([buy, sell([{ lot: "b1", quantity: "4" }])], "SPECIFIC")).toThrow(/add up to 4, not the 5/);
    expect(() => replay([buy, sell([{ lot: "nope", quantity: "5" }])], "SPECIFIC")).toThrow(/no open XYZ lot nope/);
    expect(() => replay([buy, sell([{ lot: "b1", quantity: "3" }, { lot: "b1", quantity: "2" }])], "SPECIFIC")).not.toThrow();
    const small = tx({ id: "b0", date: "2025-01-01", ticker: "XYZ", side: "BUY", quantity: "2", price: "10" });
    expect(() => replay([small, buy, sell([{ lot: "b0", quantity: "5" }])], "SPECIFIC")).toThrow(/has only 2 open/);
  });
});

describe("AVERAGE", () => {
  test("every share carries the pool's average cost; dates leave FIFO", () => {
    expect(sales("AVERAGE", "AAPL")).toEqual([
      ["aapl-4", "aapl-1", "100", "2748.50", "long"], // avg 34,501 / 200 = 172.505; 120 shares = 20,700.60
      ["aapl-4", "aapl-2", "20", "549.70", "short"],
      ["aapl-5", "aapl-2", "30", "1724.85", "long"],
      ["aapl-5", "aapl-3", "10", "574.95", "long"],
    ]);
    const left = replay(txns, "AVERAGE").lots.find((l) => l.id === "aapl-3")!;
    expect([left.quantity.toString(), left.cost.toFixed(2)]).toEqual(["40", "6900.20"]); // still 172.505 a share
  });
  test("a new buy moves the average", () => {
    const t = [
      tx({ id: "b1", date: "2025-01-02", ticker: "XYZ", side: "BUY", quantity: "10", price: "10" }),
      tx({ id: "b2", date: "2025-02-03", ticker: "XYZ", side: "BUY", quantity: "10", price: "20" }),
      tx({ id: "s1", date: "2025-03-03", ticker: "XYZ", side: "SELL", quantity: "5", price: "20" }),
    ];
    expect(brief(replay(t, "AVERAGE").realized)).toEqual([["s1", "b1", "5", "25.00", "short"]]); // basis 5 x 15
  });
});

describe("holding period and wash sales", () => {
  test("MSFT loss with a repurchase 19 days later is flagged", () => {
    const r = replay(txns, "FIFO").realized.filter((x) => x.ticker === "MSFT");
    expect(brief(r)).toEqual([
      ["msft-2", "msft-1", "40", "-1600.00", "short"],
      ["msft-4", "msft-3", "20", "1200.00", "long"], // 2025-08-20 to 2026-09-10: over a year
    ]);
    expect(r[0].washSale).toBe(true);
    expect(r[0].washSaleBuys).toEqual(["msft-3"]);
    expect(r[1].washSale).toBe(false);
  });
  test("the lot a sale relieves is not its own replacement", () => {
    const hifo = replay(txns, "HIFO").realized.find((r) => r.saleId === "aapl-4" && r.lotId === "aapl-3")!;
    expect(hifo.gain.isNegative()).toBe(true); // bought 19 days before the sale, sold in it
    expect(hifo.washSale).toBe(false);
    expect(replay(txns, "LIFO").realized.find((r) => r.saleId === "nvda-6")!.washSale).toBe(false);
  });
  test("window is 30 days either side, inclusive", () => {
    const mk = (buyDate: string) => [
      tx({ id: "b1", date: "2025-01-02", ticker: "XYZ", side: "BUY", quantity: "10", price: "10" }),
      tx({ id: "s1", date: "2025-06-02", ticker: "XYZ", side: "SELL", quantity: "10", price: "8" }),
      tx({ id: "b2", date: buyDate, ticker: "XYZ", side: "BUY", quantity: "10", price: "8" }),
    ];
    expect(replay(mk("2025-07-02"), "FIFO").realized[0].washSale).toBe(true); // +30
    expect(replay(mk("2025-07-03"), "FIFO").realized[0].washSale).toBe(false); // +31
    expect(replay(mk("2025-05-03"), "FIFO").realized[0].washSale).toBe(true); // -30 (buy before the sale)
    expect(replay(mk("2025-05-02"), "FIFO").realized[0].washSale).toBe(false); // -31
  });
  test("gains are never flagged", () => {
    expect(replay(txns, "FIFO").realized.filter((r) => r.washSale).map((r) => r.saleId)).toEqual(["msft-2"]);
  });
});

describe("valueLots", () => {
  test("unrealized at the synthetic marks, short vs long at the date", () => {
    const v = valueLots(replay(txns, "FIFO").lots, book.marks.prices, "2026-11-25");
    expect(v.map((l) => [l.id, l.marketValue.toFixed(2), l.unrealized.toFixed(2), l.term])).toEqual([
      ["aapl-3", "9400.00", "1000.00", "long"],
      ["msft-3", "9400.00", "1600.00", "long"],
      ["nvda-3", "4500.00", "1000.00", "long"],
      ["nvda-5", "3600.00", "100.00", "short"],
    ]);
  });
  test("missing price is a 400", () => {
    expect(() => valueLots(replay(txns, "FIFO").lots, {}, "2026-11-25")).toThrow(/no price for AAPL/);
  });
});

describe("replay errors", () => {
  test("selling more than is held", () => {
    const t = [
      tx({ id: "b1", date: "2025-01-02", ticker: "XYZ", side: "BUY", quantity: "10", price: "10" }),
      tx({ id: "s1", date: "2025-01-03", ticker: "XYZ", side: "SELL", quantity: "11", price: "10" }),
    ];
    expect(() => replay(t, "FIFO")).toThrow(/only 10 are held/);
  });
  test("a sale before the buy (by date) is rejected even if listed after it", () => {
    const t = [
      tx({ id: "b1", date: "2025-01-05", ticker: "XYZ", side: "BUY", quantity: "10", price: "10" }),
      tx({ id: "s1", date: "2025-01-03", ticker: "XYZ", side: "SELL", quantity: "1", price: "10" }),
    ];
    expect(() => replay(t, "FIFO")).toThrow(/only 0 are held/);
  });
  test("parseMethod", () => {
    expect(parseMethod("hifo")).toBe("HIFO");
    expect(parseMethod(undefined)).toBe("FIFO");
    expect(() => parseMethod("LOFO")).toThrow(/method must be one of/);
  });
});

describe("simulateSale", () => {
  const sale = { ticker: "NVDA", quantity: d(30), price: d(170), date: "2026-12-07", fees: d(0) };
  // Each method replays the whole history its own way, so the lots on hand differ.
  test("compares methods on the same what-if", () => {
    const g = (m: Parameters<typeof simulateSale>[1]) => brief(simulateSale(txns, m, sale));
    expect(g("FIFO")).toEqual([
      ["simulated", "nvda-3", "25", "750.00", "long"],
      ["simulated", "nvda-5", "5", "-25.00", "short"],
    ]);
    // HIFO already sold nvda-3 and nvda-5 (the dear lots); nvda-2 then nvda-1 are left.
    expect(g("HIFO")).toEqual([
      ["simulated", "nvda-2", "15", "900.00", "long"],
      ["simulated", "nvda-1", "15", "1350.00", "long"],
    ]);
    expect(g("AVERAGE")).toEqual([
      ["simulated", "nvda-3", "25", "1000.00", "long"], // pool 45 sh / 5,850.00 (130 a share); 30 sh = 3,900.00
      ["simulated", "nvda-5", "5", "200.00", "short"],
    ]);
  });
  test("does not change the book", () => {
    simulateSale(txns, "FIFO", sale);
    expect(replay(txns, "FIFO").lots.find((l) => l.id === "nvda-3")!.quantity.toString()).toBe("25");
  });
  test("ignores later trades but flags a later repurchase", () => {
    const rows = simulateSale(txns, "FIFO", { ticker: "NVDA", quantity: d(10), price: d(100), date: "2026-01-20", fees: d(0) });
    expect(brief(rows)).toEqual([["simulated", "nvda-2", "10", "-100.00", "long"]]);
    expect(rows[0].washSaleBuys).toEqual(["nvda-5"]); // bought 2026-02-02, 13 days later
  });
  test("SPECIFIC needs lots", () => {
    expect(() => simulateSale(txns, "SPECIFIC", sale)).toThrow(/needs lots/);
  });
});
