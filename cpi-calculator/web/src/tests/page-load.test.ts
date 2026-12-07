/**
 * The page's server load over a real (loopback) mock gRPC server, and the
 * check against figures BLS published.
 *
 * BLS figures (CPI news releases; these are not in data/, they are quoted
 * from the releases):
 * - June 2022: index 296.311, "increased 9.1 percent" over 12 months
 *   (release of 13 Jul 2022).
 * - December 2024: index 315.605, 2.9 percent (release of 15 Jan 2025).
 * - January 2020: 2.5 percent (release of 13 Feb 2020).
 * - January 2025: 3.0 percent (release of 12 Feb 2025).
 * The latest recorded months (Sep 2026: 3.7%, computed here) are after the
 * figures checked; no BLS number for them was available to compare with.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { CPI_SERIES_ID, loadCpi } from "$lib/server/cpi";
import { blsPct, change, convert, toSeries, yoyTable } from "$lib/cpi/calc";
import { monthLabel, money, pct, yoyChart } from "$lib/cpi/view";
import type { CpiPageData } from "$lib/cpi/types";

let stop: () => void;
let data: CpiPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadCpi(searches);
});
afterAll(() => stop?.());

describe("loadCpi", () => {
  test("every month Jan 1913 to Oct 2026 except Oct 2025", () => {
    expect(data.error).toBeUndefined();
    expect(data.seriesId).toBe(CPI_SERIES_ID);
    expect(data.months).toHaveLength(1365);
    expect(data.months[0]).toEqual({ month: "1913-01", index: 9.8 });
    expect(data.months.at(-1)).toEqual({ month: "2026-10", index: 337.511 });
    expect(data.gaps).toEqual(["2025-10"]);
  });

  test("a failing service is reported, not thrown; an unknown series is an error", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    expect(await loadCpi(failing)).toEqual({ seriesId: CPI_SERIES_ID, months: [], gaps: [], error: "down" });
    const { server, port } = await startServer("127.0.0.1:0");
    const addr = `127.0.0.1:${port}`;
    const d = await loadCpi({ security: createSecuritySearch(addr), price: createPriceSearch(addr) }, "NOPE");
    server.forceShutdown();
    expect(d.error).toBe("No CPI series NOPE");
  });
});

describe("against BLS's published figures", () => {
  test("June 2022: 296.311, +9.1% over 12 months", () => {
    const s = toSeries(data.months);
    expect(s.get("2022-06")).toBe(296.311);
    expect(blsPct(change(s, "2022-06", 12)!)).toBe(9.1);
  });

  test("December 2024: 315.605, +2.9%; January 2020: +2.5%; January 2025: +3.0%", () => {
    const s = toSeries(data.months);
    expect(s.get("2024-12")).toBe(315.605);
    expect(blsPct(change(s, "2024-12", 12)!)).toBe(2.9);
    expect(blsPct(change(s, "2020-01", 12)!)).toBe(2.5);
    expect(blsPct(change(s, "2025-01", 12)!)).toBe(3.0);
  });

  test("latest months: Sep 2026 +3.7% (not checked against BLS); Oct 2026 n/a (no Oct 2025)", () => {
    const rows = yoyTable(data.months);
    expect(rows[0].month).toBe("2026-10");
    expect(rows[0].yoy).toBeNull();
    expect(rows[1].month).toBe("2026-09");
    expect(blsPct(rows[1].yoy!)).toBe(3.7);
  });
});

describe("the page's figures", () => {
  test("$100 in Oct 2016 → Oct 2026 dollars (the page's default form)", () => {
    const s = toSeries(data.months);
    const r = convert(s, 100, "2016-10", "2026-10");
    if (!r.ok) throw new Error(r.error);
    expect(r.value).toBeCloseTo((100 * 337.511) / s.get("2016-10")!, 9);
    expect(money(r.value)).toMatch(/^\$1\d\d\.\d\d$/);
    expect(r.months).toBe(120);
  });

  test("chart windows: 10Y = 119 months (120 less Oct 2025), All = every month; gaps stay null", () => {
    const rows = yoyTable(data.months);
    const ten = yoyChart(rows, 10).data[0];
    expect(ten.x).toHaveLength(119);
    expect(ten.x.at(-1)).toBe("2026-10-01");
    expect(ten.y.at(-1)).toBeNull();
    const all = yoyChart(rows, null).data[0];
    expect(all.x).toHaveLength(1365);
    expect(all.y.slice(0, 12).every((v) => v === null)).toBe(true);
    expect(monthLabel("2026-09")).toBe("Sep 2026");
    expect(pct(null)).toBe("n/a");
  });
});
