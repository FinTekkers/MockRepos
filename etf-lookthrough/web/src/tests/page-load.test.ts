/**
 * The page's server load over a real (loopback) mock gRPC server, with
 * SPY's holdings from data/. Expected figures come from an independent
 * plain-Python computation over data/spy-holdings.json and the data/
 * lines' readable "price" fields (scripts/check_figures.py; README,
 * Verification).
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { ACCOUNT, closesOn, loadLookthrough } from "$lib/server/lookthrough";
import { readHoldings } from "$lib/server/holdings";
import type { LookthroughPageData } from "$lib/lookthrough/types";

let stop: () => void;
let searches: Searches;
let data: LookthroughPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadLookthrough(searches);
});
afterAll(() => stop?.());

const ex = (t: string) => data.exposures.find((e) => e.ticker === t)!;

describe("loadLookthrough (valued at 4 Dec 2026 closes)", () => {
  test("the illustrative account at the holdings date's closes", () => {
    expect(data.valuationDate).toBe("2026-12-04");
    expect(data.errors).toEqual([]);
    expect(data.positions.map((p) => [p.ticker, p.quantity, p.price])).toEqual([
      ["SPY", 400, 728.080017],
      ["AAPL", 300, 345.869995],
      ["MSFT", 120, 450],
      ["NVDA", 500, 138.809998],
    ]);
    expect(data.accountValue).toBeCloseTo(518398.0043, 6);
  });

  test("look-through: AAPL, NVDA, MSFT lead; direct + via SPY", () => {
    expect(data.exposures.slice(0, 5).map((e) => e.ticker)).toEqual(["AAPL", "NVDA", "MSFT", "AMZN", "GOOGL"]);
    expect(ex("AAPL")).toMatchObject({ direct: expect.closeTo(103760.9985, 6), viaFunds: expect.closeTo(23313.984191, 5) });
    expect(ex("AAPL").share).toBeCloseTo(0.2451301541, 9);
    expect(ex("NVDA").share).toBeCloseTo(0.1638132349, 9);
    expect(ex("MSFT").share).toBeCloseTo(0.1339389697, 9);
    expect(ex("AMZN").total).toBeCloseTo(11539.514929, 5);
    expect(data.exposures.reduce((s, e) => s + e.total, 0)).toBeCloseTo(data.accountValue, 6);
  });

  test("top-10 concentration and HHI over 504 securities", () => {
    const c = data.concentration;
    expect(c.top.map((e) => e.ticker)).toEqual(["AAPL", "NVDA", "MSFT", "AMZN", "GOOGL", "AVGO", "META", "GOOG", "TSLA", "LLY"]);
    expect(c.share).toBeCloseTo(0.6381831752, 9);
    expect(c.hhi).toBeCloseTo(0.1071001088, 9);
    expect(c.effectiveN).toBeCloseTo(9.337059, 5);
  });

  test("sectors (illustrative labels): IT first at 63.3 %", () => {
    expect(data.sectors[0]).toMatchObject({ sector: "Information Technology", share: expect.closeTo(0.6326629703, 9) });
    expect(data.sectors.find((s) => s.sector === "Financials")!.share).toBeCloseTo(0.0707701164, 9);
    expect(data.sectors.find((s) => s.sector === "Unallocated")!.share).toBeCloseTo(0.0005901066, 9);
    expect(data.sectors.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1, 12);
  });

  test("overlap with SPY: 64.2 %; AAPL, MSFT, NVDA doubled up", () => {
    const o = data.overlap;
    expect(o.overlap).toBeCloseTo(0.6419916812, 9);
    expect(o.lines.map((l) => l.ticker)).toEqual(["AAPL", "NVDA", "MSFT"]);
    expect(o.lines[0].fundWeight).toBeCloseTo(0.08005296, 12);
    expect(o.lines[0].active).toBeCloseTo(0.1650771941, 9);
    expect(o.doubledUp).toBeCloseTo(103760.9985 + 54000 + 69404.999, 6);
  });

  test("SPY weight changes, 25 Nov → 4 Dec 2026", () => {
    const w = data.changes!;
    expect([w.from, w.to, w.added, w.removed]).toEqual(["2026-11-25", "2026-12-04", ["RKT", "SN"], ["AES", "TECH"]]);
    expect(w.fundFlow).toBeCloseTo(0.99985936547, 10);
    expect(w.sharesChanged).toBe(25);
    expect(w.turnover).toBeCloseTo(0.023471605, 9);
    expect(w.changes.slice(0, 3).map((c) => [c.ticker, c.kind])).toEqual([
      ["MSFT", "price drift"],
      ["NVDA", "price drift"],
      ["AAPL", "price drift"],
    ]);
    expect(w.changes[0].deltaBp).toBeCloseTo(-56.5216, 6);
  });

  test("a failing price service leaves the account unpriced with errors, not a crash", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadLookthrough(failing);
    expect(d.positions).toEqual([]);
    expect(d.errors).toHaveLength(ACCOUNT.length);
    expect(d.errors[0]).toBe("SPY: down");
  });

  test("closesOn reports a ticker with no close on the date", () => {
    const r = closesOn([{ ticker: "SPY", closes: [{ date: "2026-12-03", close: 1 }] }], "2026-12-04");
    expect(r).toEqual({ prices: {}, errors: ["SPY: no close on 2026-12-04"] });
  });

  test("readHoldings: two snapshots, weights as fractions", () => {
    const h = readHoldings();
    expect(h.snapshots.map((s) => [s.asOf, s.holdings.length])).toEqual([
      ["2026-11-25", 505],
      ["2026-12-04", 505],
    ]);
    expect(h.snapshots[1].holdings[0]).toEqual({
      ticker: "AAPL",
      name: "APPLE INC",
      sector: "Information Technology",
      weight: expect.closeTo(0.08005296, 15),
      shares: 179819566,
    });
    expect(h.weightSums).toEqual([99.918793, 99.89496]);
  });
});
