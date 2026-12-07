/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * view the page renders (computeVol) for each ticker. Expected figures come
 * from an independent plain-Python computation over the data/ lines'
 * readable "price" fields (statistics.stdev, statistics.quantiles with
 * method="inclusive"; scripts/check_figures.py, see the README):
 *
 *   SPY (252): 20d 27.65%, 60d 20.48%, 120d 16.66%, EWMA 25.15%, full 15.89%
 *   BTCUSD (365): 20d 81.80%, 60d 58.61%, 120d 53.09%, EWMA 94.65%, full 48.20%
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { loadVol, TICKERS } from "$lib/server/vol";
import { computeVol, type VolView } from "$lib/vol/vol";
import type { VolPageData } from "$lib/vol/types";

let stop: () => void;
let data: VolPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadVol(searches);
});
afterAll(() => stop?.());

function view(ticker: string): VolView {
  const s = data.series.find((x) => x.ticker === ticker)!;
  const r = computeVol(ticker, s.closes, s.periodsPerYear);
  if (!r.ok) throw new Error(r.error);
  return r.view;
}
const last = <T>(xs: T[]) => xs[xs.length - 1];

describe("loadVol", () => {
  test("reads every ticker's closes with its annualisation", () => {
    expect(data.series.map((s) => s.ticker)).toEqual([...TICKERS]);
    expect(data.series.map((s) => s.closes.length)).toEqual([755, 755, 755, 1101]);
    expect(data.series.map((s) => s.periodsPerYear)).toEqual([252, 252, 252, 365]);
    expect(data.series.every((s) => !s.error)).toBe(true);
  });

  test("a failing service marks each ticker unavailable instead of failing the page", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadVol(failing);
    expect(d.series.every((s) => s.error === "down" && s.closes.length === 0)).toBe(true);
    expect(computeVol("SPY", d.series[0].closes).ok).toBe(false);
  });
});

describe("computeVol on the recorded closes", () => {
  test("SPY as of 4 Dec 2026: rolling, EWMA and full-sample vol", () => {
    const v = view("SPY");
    expect([v.firstDate, v.asOf, v.returns]).toEqual(["2023-12-01", "2026-12-04", 754]);
    expect(v.rolling.map((r) => last(r.series).value)).toEqual([
      expect.closeTo(0.2765273557, 9),
      expect.closeTo(0.2047722681, 9),
      expect.closeTo(0.166592404, 9),
    ]);
    expect(v.rolling[0].series[0]).toEqual({ date: "2024-01-02", value: expect.closeTo(0.0976424561, 9) });
    expect(last(v.ewma).value).toBeCloseTo(0.2514992203, 9);
    expect(v.fullSample).toBeCloseTo(0.1588990791, 9);
  });

  test("SPY cone matches the independent quantiles", () => {
    const c20 = view("SPY").cone.find((c) => c.window === 20)!;
    expect(c20.count).toBe(735);
    expect(c20.min).toBeCloseTo(0.0541290495, 9);
    expect(c20.q25).toBeCloseTo(0.099748322, 9);
    expect(c20.median).toBeCloseTo(0.1209276551, 9);
    expect(c20.q75).toBeCloseTo(0.1473749771, 9);
    expect(c20.max).toBeCloseTo(0.5373759673, 9);
    const c250 = view("SPY").cone.find((c) => c.window === 250)!;
    expect([c250.count, c250.latest]).toEqual([505, expect.closeTo(0.1512925572, 9)]);
  });

  test("BTCUSD is annualised with 365 over 1,100 returns (weekends included)", () => {
    const v = view("BTCUSD");
    expect([v.periodsPerYear, v.returns, v.asOf]).toEqual([365, 1100, "2026-12-05"]);
    expect(v.rolling.map((r) => last(r.series).value)).toEqual([
      expect.closeTo(0.8180275259, 9),
      expect.closeTo(0.5861412167, 9),
      expect.closeTo(0.5308504906, 9),
    ]);
    expect(last(v.ewma).value).toBeCloseTo(0.9465161028, 9);
    const c120 = v.cone.find((c) => c.window === 120)!;
    expect([c120.count, c120.median]).toEqual([981, expect.closeTo(0.4858120342, 9)]);
  });

  test("XLK and TQQQ: latest 20-day and full-sample vol; TQQQ (3× daily Nasdaq-100) runs at ≈ 4.07× SPY's vol", () => {
    expect(last(view("XLK").rolling[0].series).value).toBeCloseTo(0.5421935839, 9);
    expect(view("TQQQ").fullSample).toBeCloseTo(0.6462339901, 9);
    expect(view("TQQQ").cone.find((c) => c.window === 60)!.max).toBeCloseTo(1.1566852038, 9);
    expect(view("TQQQ").fullSample / view("SPY").fullSample).toBeCloseTo(4.07, 2);
  });
});
