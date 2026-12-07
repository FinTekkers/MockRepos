/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * numbers the page renders (buildBreakevens) for 25 Nov 2026.
 *
 * 91282CPU9 (TII 1⅞ 01/15/36) matches valuation-service on the live
 * /free/tips page for the same price (MockRepos tips/data/load.json):
 * reference CPI 336.54800, index ratio 1.03574, real yield 2.738%.
 * The nominal yield and breakeven match an independent Python computation:
 * 91282CPJ4 (15 Nov 2035) 4.791486%, the 15 Feb 2036 mean of 91282CPZ8
 * 4.797200% and 912810FT0 4.599854%, interpolated 61/92 of the way:
 * 4.729850%, breakeven 1.991774% = 199.2 bp.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { loadBreakeven, PRICE_DATE } from "$lib/server/breakeven";
import { buildBreakevens, type BreakevenResult } from "$lib/breakeven/breakeven";
import { breakevenChart, yieldsChart, dateLabel, monthLabel, bp } from "$lib/breakeven/view";
import type { BreakevenPageData } from "$lib/breakeven/types";

let stop: () => void;
let data: BreakevenPageData;
let result: BreakevenResult;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadBreakeven(searches);
  result = buildBreakevens(data);
});
afterAll(() => stop?.());

describe("loadBreakeven", () => {
  test("reads outstanding TIPS, notes and bonds with their 25 Nov prices, and CPI-U", () => {
    expect(data.errors).toEqual([]);
    expect(data.priceDate).toBe(PRICE_DATE);
    expect(data.settlement).toBe("2026-11-25");
    expect(data.tips).toHaveLength(53);
    expect(data.nominals).toHaveLength(353);
    expect(data.unpriced).toEqual({ tips: 0, nominals: 4 });
    expect(data.tips.every((t) => t.kind === "TIPS" && t.baseCpi! > 0)).toBe(true);
    expect(data.nominals.every((b) => b.maturity > PRICE_DATE)).toBe(true);
    expect(data.cpi.at(-1)).toEqual({ date: "2026-10-01", close: 337.511 });
  });

  test("a failing service is reported, not thrown", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadBreakeven(failing);
    expect(d.errors).toEqual(["TIPS: down", "Notes: down", "Bonds: down", "CPI-U: down"]);
    expect(d.tips).toEqual([]);
    const r = buildBreakevens(d);
    expect(r.rows).toEqual([]);
  });
});

describe("breakevens on 25 Nov 2026", () => {
  test("every TIPS gets a row; nothing skipped", () => {
    expect(result.rows).toHaveLength(53);
    expect(result.skipped).toEqual([]);
    expect(result.referenceCpi).toEqual({ value: 336.548, months: ["2026-08", "2026-09"] });
  });

  test("91282CPU9 matches valuation-service and the Python check", () => {
    const r = result.rows.find((x) => x.cusip === "91282CPU9")!;
    expect(r.indexRatio).toBe(1.03574);
    expect(r.realYield.toFixed(3)).toBe("2.738");
    expect(r.nominalHow).toBe("interpolated");
    expect(r.nominalFrom).toEqual(["91282CPJ4", "91282CPZ8", "912810FT0"]);
    expect(r.nominalYield).toBeCloseTo(4.72985, 5);
    expect(r.breakeven).toBeCloseTo(1.991774, 5);
    expect(bp(r.breakeven)).toBe("199.2");
  });

  test("TIPS beyond one year sit in a plausible breakeven band", () => {
    const longer = result.rows.filter((r) => r.years >= 1);
    expect(longer.length).toBe(48);
    for (const r of longer) {
      expect(r.breakeven, r.cusip).toBeGreaterThan(1.3);
      expect(r.breakeven, r.cusip).toBeLessThan(2.5);
    }
  });

  test("chart specs: one breakeven series (bp), two yield series (%)", () => {
    const be = breakevenChart(result.rows);
    expect(be.data).toHaveLength(1);
    expect(be.data[0].y[result.rows.findIndex((r) => r.cusip === "91282CPU9")]).toBe(199.2);
    expect(be.layout.showlegend).toBe(false);
    const yc = yieldsChart(result.rows);
    expect(yc.data.map((d) => d.name)).toEqual(["Nominal yield (interpolated)", "TIPS real yield"]);
    expect(dateLabel("2036-01-15")).toBe("15 Jan 2036");
    expect(monthLabel("2026-09")).toBe("Sep 2026");
  });
});
