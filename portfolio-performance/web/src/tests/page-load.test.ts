/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * figures the page renders from it, for the default as-of date (4 Dec 2026,
 * the last recorded close).
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { loadPerformance } from "$lib/server/performance";
import { dailyValues, periodTable, summary } from "$lib/perf/performance";
import type { PerfPageData } from "$lib/perf/types";

let stop: () => void;
let data: PerfPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadPerformance(searches);
});
afterAll(() => stop?.());

describe("loadPerformance", () => {
  test("reads the portfolio and every ticker's closes, with no errors", () => {
    expect(data.errors).toEqual([]);
    expect(Object.keys(data.closes)).toEqual(["AAPL", "MSFT", "NVDA", "XLK", "SPY"]);
    for (const c of Object.values(data.closes)) expect(c).toHaveLength(289);
    expect(data.portfolio.flows).toHaveLength(5);
  });
  test("the page's headline figures", () => {
    const values = dailyValues(data.portfolio, data.closes);
    expect(summary(values, data.portfolio.flows).marketValue.toFixed(2)).toBe("129667.65");
    const si = periodTable(values, data.closes.SPY)[3];
    expect([si.twr.toFixed(4), si.benchmark.toFixed(4), si.mwr.toFixed(4)]).toEqual(["0.0913", "0.1099", "0.0832"]);
  });
  test("a failing price read is reported per ticker, not thrown", async () => {
    const { server, port } = await startServer("127.0.0.1:0");
    try {
      const addr = `127.0.0.1:${port}`;
      const failing: Searches = {
        security: createSecuritySearch(addr),
        price: () => Promise.reject(new Error("price service down")),
      };
      const d = await loadPerformance(failing);
      expect(d.errors).toHaveLength(5);
      expect(d.errors[0]).toMatch(/AAPL: price service down/);
    } finally {
      server.forceShutdown();
    }
  });
});
