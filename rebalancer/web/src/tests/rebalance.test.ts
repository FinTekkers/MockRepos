/**
 * The starter logic on small accounts worked by hand: prices on a date,
 * drift and bands, both trade modes with rounding, the cash buffer and the
 * minimum trade, and the input validators. Recorded-data figures are in
 * page-load.test.ts.
 */
import { describe, expect, test } from "vitest";
import { breaches, monthEnds, needsRebalance, pricesOn, proposeTrades, snapshot } from "$lib/rebal/rebalance";
import { parseAccount, parseSettings } from "$lib/rebal/inputs";
import { signed, weight } from "$lib/rebal/format";
import type { Settings } from "$lib/rebal/types";

const settings = (targets: Record<string, number>, extra: Partial<Settings> = {}): Settings => ({
  targets,
  band: { kind: "absolute", value: 0.05 },
  cashBuffer: 0,
  minTrade: 0,
  ...extra,
});
const brief = (trades: { side: string; shares: number; ticker: string }[]) => trades.map((t) => `${t.side} ${t.shares} ${t.ticker}`);

describe("prices and dates", () => {
  const closes = {
    A: [
      { date: "2026-01-29", close: 10 },
      { date: "2026-01-30", close: 11 },
      { date: "2026-02-02", close: 12 },
    ],
    B: [{ date: "2026-02-03", close: 5 }],
  };

  test("pricesOn takes the last close on or before the date and leaves out tickers with none", () => {
    expect(pricesOn(closes, "2026-02-01")).toEqual({ A: { date: "2026-01-30", close: 11 } });
    expect(pricesOn(closes, "2026-02-03")).toEqual({ A: { date: "2026-02-02", close: 12 }, B: { date: "2026-02-03", close: 5 } });
  });

  test("monthEnds: the last date of each month, newest first", () => {
    expect(monthEnds(["2026-01-29", "2026-01-30", "2026-02-02", "2026-02-03", "2026-01-30"])).toEqual(["2026-02-03", "2026-01-30"]);
  });
});

describe("drift and bands", () => {
  // A 6 × 100 = 600, B 4 × 50 = 200, cash 200: total 1,000.
  const holdings = [
    { ticker: "A", quantity: 6 },
    { ticker: "B", quantity: 4 },
  ];
  const prices = { A: 100, B: 50 };

  test("weights of the whole account; targets scaled by (1 − buffer); drift = weight − target", () => {
    const s = snapshot(holdings, 200, prices, settings({ A: 0.5, B: 0.5 }, { cashBuffer: 0.2 }));
    expect(s.total).toBe(1000);
    expect(s.rows.map((r) => [r.ticker, r.weight, r.target])).toEqual([
      ["A", 0.6, 0.4],
      ["B", 0.2, 0.4],
    ]);
    expect(s.rows[0].drift).toBeCloseTo(0.2, 15);
    expect(s.rows[1].relDrift).toBeCloseTo(-0.5, 15);
    expect([s.cashWeight, s.cashTarget]).toEqual([0.2, 0.2]);
  });

  test("absolute vs relative bands on the same drift", () => {
    // No cash: A 75% vs 70% (+5 pts, +7.1% of target), B 25% vs 30% (−5 pts, −16.7%).
    const s = (band: Settings["band"]) => snapshot(holdings, 0, prices, settings({ A: 0.7, B: 0.3 }, { band }));
    expect(s({ kind: "absolute", value: 0.05 }).rows.map((r) => r.breach)).toEqual([false, false]);
    expect(s({ kind: "relative", value: 0.1 }).rows.map((r) => r.breach)).toEqual([false, true]);
    expect(needsRebalance(s({ kind: "relative", value: 0.25 }))).toBe(false);
    expect(breaches(0.0500001, 0.2, { kind: "absolute", value: 0.05 })).toBe(true);
  });

  test("a holding with no target is listed last and breaches as soon as it is held", () => {
    const s = snapshot([...holdings, { ticker: "C", quantity: 1 }], 100, { ...prices, C: 100 }, settings({ A: 0.5, B: 0.5 }));
    expect(s.rows.map((r) => r.ticker)).toEqual(["A", "B", "C"]);
    expect([s.rows[2].target, s.rows[2].relDrift, s.rows[2].breach]).toEqual([0, Infinity, true]);
  });

  test("a missing price is an error, not a zero", () => {
    expect(() => snapshot(holdings, 0, { A: 100 }, settings({ A: 0.5, B: 0.5 }))).toThrow(/no price for B/);
  });
});

describe("full rebalance", () => {
  test("to target: sells round to the nearest share, buys round down", () => {
    // A 7 × 100, B 3 × 30, cash 10: total 800, 400 each. A: −3 shares; B: 310 / 30 = 10.33 → 10.
    const p = proposeTrades(
      [
        { ticker: "A", quantity: 7 },
        { ticker: "B", quantity: 3 },
      ],
      10,
      { A: 100, B: 30 },
      settings({ A: 0.5, B: 0.5 })
    );
    expect(brief(p.trades)).toEqual(["SELL 3 A", "BUY 10 B"]);
    expect(p.after.cash).toBeCloseTo(10, 10);
    expect(p.after.total).toBeCloseTo(800, 10);
    expect(p.turnover).toBeCloseTo(600 / 800, 15);
  });

  test("buys are trimmed when rounding would spend more cash than there is", () => {
    // A 10 × 100, B 0 × 40, no cash; 56/44. A: −4.4 → sell 4 (+400); B: 440 / 40 = 11 (−440) → trim to 10.
    const p = proposeTrades(
      [
        { ticker: "A", quantity: 10 },
        { ticker: "B", quantity: 0 },
      ],
      0,
      { A: 100, B: 40 },
      settings({ A: 0.56, B: 0.44 })
    );
    expect(brief(p.trades)).toEqual(["SELL 4 A", "BUY 10 B"]);
    expect(p.after.cash).toBeCloseTo(0, 10);
  });

  test("the cash buffer is kept back: 10% of 1,000", () => {
    const p = proposeTrades([{ ticker: "A", quantity: 0 }], 1000, { A: 100 }, settings({ A: 1 }, { cashBuffer: 0.1 }));
    expect(brief(p.trades)).toEqual(["BUY 9 A"]);
    expect(p.after.cash).toBe(100);
  });

  test("trades under the minimum size are skipped", () => {
    // A 5 × 100, B 6 × 80, cash 120: total 1,100; 60/40 → 660 and 440. A: +1.6 → buy 1 (100);
    // B: −0.5 → sell 1, worth 80, under the 90 minimum.
    const p = proposeTrades(
      [
        { ticker: "A", quantity: 5 },
        { ticker: "B", quantity: 6 },
      ],
      120,
      { A: 100, B: 80 },
      settings({ A: 0.6, B: 0.4 }, { minTrade: 90 })
    );
    expect(brief(p.trades)).toEqual(["BUY 1 A"]);
    expect(brief(p.skipped)).toEqual(["SELL 1 B"]);
  });

  test("a holding with no target is sold out", () => {
    const p = proposeTrades([{ ticker: "A", quantity: 3 }], 0, { A: 10, B: 10 }, settings({ B: 1 }));
    expect(brief(p.trades)).toEqual(["BUY 3 B", "SELL 3 A"]);
  });
});

describe("cash-flow only", () => {
  test("nothing is sold: the cash goes to the underweight asset", () => {
    // A 10 × 100 (overweight), B 0 × 50, cash 500: total 1,500, 750 each. B's shortfall 750 > 500 → 10 shares.
    const p = proposeTrades(
      [
        { ticker: "A", quantity: 10 },
        { ticker: "B", quantity: 0 },
      ],
      500,
      { A: 100, B: 50 },
      settings({ A: 0.5, B: 0.5 }),
      "cashflow"
    );
    expect(brief(p.trades)).toEqual(["BUY 10 B"]);
    expect(p.trades.every((t) => t.side === "BUY")).toBe(true);
  });

  test("short of cash, each shortfall gets its share; then a one-share top-up of the largest gap", () => {
    // Total 1,100, 550 each. Floors: A 550 / 300 → 1, B 550 / 100 → 5; 300 left. Gaps: A 250, B 50 → one more A.
    const p = proposeTrades(
      [
        { ticker: "A", quantity: 0 },
        { ticker: "B", quantity: 0 },
      ],
      1100,
      { A: 300, B: 100 },
      settings({ A: 0.5, B: 0.5 }),
      "cashflow"
    );
    expect(brief(p.trades)).toEqual(["BUY 2 A", "BUY 5 B"]);
    expect(p.after.cash).toBe(0);
  });

  test("proportional split: 600 of spare cash against shortfalls of 600 and 300", () => {
    // A 0, B 3 × 100, C 6 × 100, cash 600: total 1,500; 40/40/20 → 600, 600, 300.
    // Shortfalls 600, 300, 0 (C is over); S = 900 > 600 → ×2/3: 400 → 4 A, 200 → 2 B.
    const p = proposeTrades(
      [
        { ticker: "A", quantity: 0 },
        { ticker: "B", quantity: 3 },
        { ticker: "C", quantity: 6 },
      ],
      600,
      { A: 100, B: 100, C: 100 },
      settings({ A: 0.4, B: 0.4, C: 0.2 }),
      "cashflow"
    );
    expect(brief(p.trades)).toEqual(["BUY 4 A", "BUY 2 B"]);
  });

  test("no spare cash above the buffer: no trades", () => {
    const p = proposeTrades([{ ticker: "A", quantity: 9 }], 100, { A: 100 }, settings({ A: 1 }, { cashBuffer: 0.1 }), "cashflow");
    expect(p.trades).toEqual([]);
  });
});

describe("inputs and display", () => {
  test("parseAccount: whole shares, no duplicates, non-negative cash", () => {
    expect(parseAccount({ holdings: [{ ticker: "SPY", quantity: 2 }], cash: 5, _note: "x" })).toMatchObject({ cash: 5, note: "x" });
    expect(() => parseAccount({ holdings: [{ ticker: "SPY", quantity: 1.5 }], cash: 0 })).toThrow(/whole shares/);
    expect(() => parseAccount({ holdings: [{ ticker: "SPY", quantity: 1 }, { ticker: "SPY", quantity: 1 }], cash: 0 })).toThrow(/twice/);
    expect(() => parseAccount({ holdings: [], cash: -1 })).toThrow(/cash/);
  });

  test("parseSettings: targets sum to 1, a known band kind, a buffer below 1", () => {
    const ok = { targets: { A: 0.5, B: 0.5 }, band: { kind: "relative", value: 0.2 }, cashBuffer: 0.01, minTrade: 100 };
    expect(parseSettings(ok).band).toEqual({ kind: "relative", value: 0.2 });
    expect(() => parseSettings({ ...ok, targets: { A: 0.5, B: 0.4 } })).toThrow(/sum to 1/);
    expect(() => parseSettings({ ...ok, band: { kind: "bps", value: 1 } })).toThrow(/band.kind/);
    expect(() => parseSettings({ ...ok, cashBuffer: 1 })).toThrow(/below 1/);
  });

  test("format helpers", () => {
    expect(weight(0.12345)).toBe("12.35%");
    expect(signed(-0.034607, 2, " pts")).toBe("−3.46 pts");
    expect(signed(Infinity)).toBe("new");
  });
});
