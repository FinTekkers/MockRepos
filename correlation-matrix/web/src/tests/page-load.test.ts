/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * matrix and rolling correlations the page renders from it. Expected
 * figures come from an independent Python computation over the data/
 * lines' readable "price" fields (statistics.correlation; see
 * scripts/check_figures.py and the README, Verification).
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { loadCorr, TICKERS } from "$lib/server/corr";
import { correlationMatrix, rankedPairs, rollingCorrelation } from "$lib/corr/correlation";
import type { CorrPageData } from "$lib/corr/types";

let stop: () => void;
let data: CorrPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadCorr(searches);
});
afterAll(() => stop?.());

const LONG = ["SPY", "XLK", "TQQQ", "BTCUSD"];
const closesOf = (t: string) => data.series.find((s) => s.ticker === t)!.closes;
const at = (m: ReturnType<typeof correlationMatrix>, a: string, b: string) =>
  m.matrix[m.tickers.indexOf(a)][m.tickers.indexOf(b)];

describe("loadCorr", () => {
  test("reads every ticker's closes", () => {
    expect(data.series.map((s) => s.ticker)).toEqual([...TICKERS]);
    expect(data.series.map((s) => s.closes.length)).toEqual([755, 755, 755, 1101, 289, 289]);
    expect(data.series.every((s) => !s.error)).toBe(true);
  });

  test("a failing service marks each ticker unavailable instead of failing the page", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadCorr(failing);
    expect(d.series.every((s) => s.error === "down" && s.closes.length === 0)).toBe(true);
  });
});

describe("the matrix on the recorded closes (to 4 Dec 2026)", () => {
  test("the four 3-year series, all 754 common returns", () => {
    const m = correlationMatrix(data.series, LONG, 0);
    expect([m.n, m.from, m.to]).toEqual([754, "2023-12-04", "2026-12-04"]);
    expect(at(m, "SPY", "XLK")).toBeCloseTo(0.894159981972, 10);
    expect(at(m, "SPY", "TQQQ")).toBeCloseTo(0.945537996619, 10);
    expect(at(m, "SPY", "BTCUSD")).toBeCloseTo(0.389769448999, 10);
    expect(at(m, "XLK", "TQQQ")).toBeCloseTo(0.968902283044, 10);
    expect(at(m, "XLK", "BTCUSD")).toBeCloseTo(0.354423442828, 10);
    expect(at(m, "TQQQ", "BTCUSD")).toBeCloseTo(0.381713407527, 10);
  });

  test("the 1Y window: the last 252 returns", () => {
    const m = correlationMatrix(data.series, LONG, 252);
    expect([m.n, m.from]).toEqual([252, "2025-12-04"]);
    expect(at(m, "SPY", "BTCUSD")).toBeCloseTo(0.47354426996, 10);
    expect(at(m, "XLK", "TQQQ")).toBeCloseTo(0.968087364226, 10);
  });

  test("adding AAPL and NVDA cuts every pair to their 288 returns from 14 Oct 2025", () => {
    const m = correlationMatrix(data.series, [...TICKERS], 252 * 2);
    expect([m.n, m.from]).toEqual([288, "2025-10-14"]);
    expect(at(m, "SPY", "XLK")).toBeCloseTo(0.877669699162, 10);
    expect(at(m, "SPY", "NVDA")).toBeCloseTo(0.695848017549, 10);
    expect(at(m, "AAPL", "NVDA")).toBeCloseTo(0.102374659654, 10);
    expect(at(m, "BTCUSD", "AAPL")).toBeCloseTo(0.140297110941, 10);
    const pairs = rankedPairs(m);
    expect([pairs[0].a, pairs[0].b]).toEqual(["XLK", "TQQQ"]);
    expect([pairs[pairs.length - 1].a, pairs[pairs.length - 1].b]).toEqual(["AAPL", "NVDA"]);
  });
});

describe("rolling 60-day correlation", () => {
  test("SPY/BTCUSD: 695 windows from 29 Feb 2024", () => {
    const r = rollingCorrelation(closesOf("SPY"), closesOf("BTCUSD"));
    expect([r.window, r.values.length, r.dates[0], r.dates[r.dates.length - 1]]).toEqual([60, 695, "2024-02-29", "2026-12-04"]);
    expect(r.values[0]).toBeCloseTo(0.004951460577, 10);
    expect(r.values[r.values.length - 1]).toBeCloseTo(0.535012065887, 10);
    expect(Math.max(...r.values)).toBeCloseTo(0.671138, 6);
  });

  test("SPY/XLK and AAPL/NVDA", () => {
    const sx = rollingCorrelation(closesOf("SPY"), closesOf("XLK"));
    expect(sx.values[sx.values.length - 1]).toBeCloseTo(0.927273477957, 10);
    expect(Math.min(...sx.values)).toBeCloseTo(0.761831, 6);
    const an = rollingCorrelation(closesOf("AAPL"), closesOf("NVDA"));
    expect([an.values.length, an.dates[0]]).toEqual([229, "2026-01-08"]);
    expect(an.values[0]).toBeCloseTo(0.133230949541, 10);
    expect(Math.min(...an.values)).toBeCloseTo(-0.2444, 4);
  });
});
