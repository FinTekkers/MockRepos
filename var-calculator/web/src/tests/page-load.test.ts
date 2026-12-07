/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * risk view the page renders from it (computeRisk) for the illustrative
 * portfolio. Expected figures come from an independent Python computation
 * over the data/ lines' readable "price" fields (statistics.covariance,
 * NormalDist; see the README, Verification):
 *
 *   755 common dates 2023-12-01 → 2026-12-04, 754 daily P&Ls
 *   value 1,288,586.59 (SPY 728,080.02, XLK 321,619.996, TQQQ 148,170.00, BTC 90,716.58)
 *   95%: hist VaR 30,407.67, ES 45,698.73 (k = 38); param VaR 31,232.68, ES 39,460.48
 *   99%: hist VaR 55,799.20, ES 73,497.99 (k = 8);  param VaR 44,651.55, ES 51,323.95
 *   μ 1,155.10, σ 19,690.37; 10-day 99% hist 176,452.56
 *   backtest (250-day window, 504 days): 29 exceptions at 95%, 10 at 99%;
 *   last 250 days at 99%: 5 (yellow)
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { loadVar, TICKERS } from "$lib/server/var";
import { computeRisk, type RiskView } from "$lib/var/risk";
import type { VarPageData } from "$lib/var/types";

let stop: () => void;
let data: VarPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadVar(searches);
});
afterAll(() => stop?.());

function view(lookback = 0): RiskView {
  const r = computeRisk({ series: data.series, holdings: data.portfolio.holdings, lookback });
  if (!r.ok) throw new Error(r.error);
  return r.view;
}

describe("loadVar", () => {
  test("reads every ticker's closes and the illustrative portfolio", () => {
    expect(data.series.map((s) => s.ticker)).toEqual([...TICKERS]);
    expect(data.series.map((s) => s.closes.length)).toEqual([755, 755, 755, 1101]);
    expect(data.series.every((s) => !s.error)).toBe(true);
    expect(data.portfolio.illustrative).toBe(true);
    expect(data.portfolio.note).toMatch(/ILLUSTRATIVE/);
  });

  test("a failing service marks each ticker unavailable instead of failing the page", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadVar(failing);
    expect(d.series.every((s) => s.error === "down" && s.closes.length === 0)).toBe(true);
    expect(computeRisk({ series: d.series, holdings: d.portfolio.holdings, lookback: 0 }).ok).toBe(false);
  });
});

describe("computeRisk on the recorded closes (as of 4 Dec 2026)", () => {
  test("holdings valued at the last common close", () => {
    const v = view();
    expect([v.asOf, v.firstDate, v.pnl.length]).toEqual(["2026-12-04", "2023-12-04", 754]);
    expect(v.total).toBeCloseTo(1288586.588124, 4);
    expect(v.book.map((p) => p.ticker)).toEqual(["SPY", "XLK", "TQQQ", "BTCUSD"]);
    expect(v.book[3].value).toBeCloseTo(90716.578124, 4);
    expect(v.book.reduce((s, p) => s + p.weight, 0)).toBeCloseTo(1, 12);
  });

  test("full history: historical and parametric VaR / ES at 95% and 99%", () => {
    const [r95, r99] = view().rows;
    expect(r95.historical.tail).toBe(38);
    expect(r95.historical.var).toBeCloseTo(30407.666701, 3);
    expect(r95.historical.es).toBeCloseTo(45698.729617, 3);
    expect(r95.parametric.mu).toBeCloseTo(1155.09983, 3);
    expect(r95.parametric.sigma).toBeCloseTo(19690.369301, 3);
    expect(r95.parametric.var).toBeCloseTo(31232.675531, 3);
    expect(r95.parametric.es).toBeCloseTo(39460.477111, 3);
    expect(r99.historical.tail).toBe(8);
    expect(r99.historical.var).toBeCloseTo(55799.199433, 3);
    expect(r99.historical.es).toBeCloseTo(73497.994976, 3);
    expect(r99.parametric.var).toBeCloseTo(44651.548932, 3);
    expect(r99.parametric.es).toBeCloseTo(51323.952434, 3);
    expect(r99.scaled.historical).toBeCloseTo(176452.5618, 2);
    expect(r99.scaled.parametric).toBeCloseTo(141200.5957, 2);
  });

  test("last 250 days", () => {
    const [r95, r99] = view(250).rows;
    expect(r95.historical.var).toBeCloseTo(30717.436849, 3);
    expect(r99.historical).toMatchObject({ tail: 3, n: 250 });
    expect(r99.historical.es).toBeCloseTo(78133.517053, 3);
    expect(r99.parametric.var).toBeCloseTo(47852.803016, 3);
  });

  test("backtest: exceptions counted against a rolling 250-day historical VaR", () => {
    const v = view();
    const [b95, b99] = v.backtests;
    expect([b95.tested, b95.exceptions.length, b99.exceptions.length]).toEqual([504, 29, 10]);
    expect(b99.expected).toBeCloseTo(5.04, 10);
    expect(b99.exceptions[0].date).toBe("2024-12-18");
    expect(b99.exceptions[0].pnl).toBeCloseTo(-53303.19, 1);
    expect(b99.exceptions[0].var).toBeCloseTo(45865.47, 1);
    expect(v.basel).toEqual({ days: 250, exceptions: 5, zone: "yellow" });
  });

  test("the lookback changes the VaR but not the backtest", () => {
    expect(view(250).backtests[1].exceptions.length).toBe(10);
    expect(view(10_000).pnl.length).toBe(754);
  });
});
