// Strategies at expiry: legs, P&L, breakevens and extremes, worked by hand
// on round premiums, plus the page-default straddle against the
// independent Python check (scripts/check_figures.py).
import { describe, expect, test } from "vitest";
import { price, type Inputs } from "$lib/options/bs";
import {
  STRATEGIES,
  buildStrategy,
  intrinsic,
  netPremium,
  pnlAtExpiry,
  pnlToday,
  spotGrid,
  summarize,
  type Leg,
} from "$lib/options/strategy";
import { payoffSpec } from "$lib/options/charts";

const market: Inputs = { spot: 100, strike: 100, T: 0.25, r: 0.04, q: 0.01, sigma: 0.25 };
const call = (strike: number, quantity: number, premium: number): Leg => ({ type: "call", strike, quantity, premium });
const put = (strike: number, quantity: number, premium: number): Leg => ({ type: "put", strike, quantity, premium });

describe("legs and P&L by hand", () => {
  test("intrinsic values", () => {
    expect([intrinsic("call", 100, 110), intrinsic("call", 100, 90)]).toEqual([10, 0]);
    expect([intrinsic("put", 100, 90), intrinsic("put", 100, 110)]).toEqual([10, 0]);
  });

  test("long call, premium 5: −5 below the strike, breakeven 105, unlimited profit", () => {
    const legs = [call(100, 1, 5)];
    expect([pnlAtExpiry(legs, 80), pnlAtExpiry(legs, 100), pnlAtExpiry(legs, 120)]).toEqual([-5, -5, 15]);
    expect(summarize(legs)).toEqual({ netPremium: 5, breakevens: [105], maxProfit: null, maxLoss: -5 });
  });

  test("long put, premium 4: breakeven 96, max profit 96 at spot 0", () => {
    expect(summarize([put(100, 1, 4)])).toEqual({ netPremium: 4, breakevens: [96], maxProfit: 96, maxLoss: -4 });
  });

  test("short call: unlimited loss", () => {
    expect(summarize([call(100, -1, 5)])).toMatchObject({ breakevens: [105], maxProfit: 5, maxLoss: null });
  });

  test("straddle, premiums 5 + 4: breakevens 91 and 109, max loss −9 at the strike", () => {
    const s = summarize([call(100, 1, 5), put(100, 1, 4)]);
    expect(s.breakevens).toEqual([91, 109]);
    expect([s.maxProfit, s.maxLoss, s.netPremium]).toEqual([null, -9, 9]);
  });

  test("bull call spread 100/110 for 6 − 2: breakeven 104, max profit 6, max loss −4", () => {
    const legs = [call(100, 1, 6), call(110, -1, 2)];
    expect(pnlAtExpiry(legs, 150)).toBe(6);
    expect(summarize(legs)).toEqual({ netPremium: 4, breakevens: [104], maxProfit: 6, maxLoss: -4 });
  });

  test("bear put spread 110/100 for 7 − 3: breakeven 106, max profit 6, max loss −4", () => {
    const legs = [put(110, 1, 7), put(100, -1, 3)];
    expect(summarize(legs)).toEqual({ netPremium: 4, breakevens: [106], maxProfit: 6, maxLoss: -4 });
  });
});

describe("buildStrategy", () => {
  test("every strategy's legs are priced with Black-Scholes-Merton at their own strike", () => {
    for (const s of STRATEGIES) {
      const legs = buildStrategy(s.kind, 95, 105, market);
      for (const l of legs) expect(l.premium).toBeCloseTo(price(l.type, { ...market, strike: l.strike }), 14);
    }
  });

  test("spreads order the strikes whichever way they are entered", () => {
    const bull = buildStrategy("bull-call-spread", 110, 100, market);
    expect(bull.map((l) => [l.type, l.strike, l.quantity])).toEqual([["call", 100, 1], ["call", 110, -1]]);
    const bear = buildStrategy("bear-put-spread", 100, 110, market);
    expect(bear.map((l) => [l.type, l.strike, l.quantity])).toEqual([["put", 110, 1], ["put", 100, -1]]);
    expect(netPremium(bull)).toBeGreaterThan(0);
    expect(netPremium(bear)).toBeGreaterThan(0);
  });

  test("page default straddle (SPY 728.08, K 730, 30 days, σ 20%, SOFR r) matches the Python check", () => {
    const m: Inputs = { spot: 728.080017, strike: 730, T: 30 / 365, r: 365 * Math.log(1 + 0.0391 / 360), q: 0, sigma: 0.2 };
    const s = summarize(buildStrategy("straddle", 730, 730, m));
    expect(s.netPremium).toBeCloseTo(16.875375671800214 + 16.4207749825606, 9);
    expect(s.breakevens[0]).toBeCloseTo(696.7038493456391, 9);
    expect(s.breakevens[1]).toBeCloseTo(763.2961506543609, 9);
  });

  test("P&L today at today's spot is zero (the premiums are the model values)", () => {
    for (const s of STRATEGIES) {
      expect(pnlToday(buildStrategy(s.kind, 95, 105, market), market.spot, market)).toBeCloseTo(0, 12);
    }
  });
});

describe("chart", () => {
  test("spotGrid includes the ends and every strike inside", () => {
    const g = spotGrid(80, 120, 5, [95, 130]);
    expect(g).toEqual([80, 90, 95, 100, 110, 120]);
  });

  test("payoffSpec: expiry and today lines over the grid, strikes and spot marked", () => {
    const legs = buildStrategy("bull-call-spread", 95, 105, market);
    const spec = payoffSpec(legs, market);
    expect(spec.data).toHaveLength(2);
    const [expiry, today] = spec.data as { x: number[]; y: number[] }[];
    expect(expiry.x.length).toBe(today.x.length);
    expect(expiry.x).toContain(95);
    expect(expiry.x).toContain(105);
    expect(expiry.y[0]).toBeCloseTo(-netPremium(legs), 12);
    expect((spec.layout.shapes as unknown[]).length).toBe(3);
  });
});
