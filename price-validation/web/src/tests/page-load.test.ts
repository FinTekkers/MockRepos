/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * exception list the page renders from it (runChecks with the default
 * thresholds, as of 5 Dec 2026) for each scenario. The expected lines come
 * from scripts/check_exceptions.py, an independent plain-Python rewrite of
 * the rules over the data/ lines' readable fields (see the README,
 * Verification); the two agree line for line.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { AS_OF, SERIES, loadValidation } from "$lib/server/validation";
import { DEFAULT_THRESHOLDS, countBySeverity, runChecks } from "$lib/pv/checks";
import { applyScenario, markScenario, type ScenarioId } from "$lib/pv/scenarios";
import { seriesSpec } from "$lib/pv/charts";
import type { Exception, ValidationPageData } from "$lib/pv/types";

let stop: () => void;
let data: ValidationPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadValidation(searches);
});
afterAll(() => stop?.());

const line = (e: Exception) => `${e.severity} ${e.rule} ${e.seriesId} ${e.date}`;
function run(id: ScenarioId): Exception[] {
  const series = applyScenario(data.series, data.synthetic, id);
  return markScenario(runChecks(series, data.defaults, data.holidays), series, data.synthetic, id);
}

describe("loadValidation", () => {
  test("reads every series over gRPC, with the calendars and the labelled synthetic feed", () => {
    expect(data.series.map((s) => s.id)).toEqual(SERIES.map((s) => s.id));
    expect(data.series.map((s) => s.observations.length)).toEqual([132, 129, 129, 129, 131, 188, 92]);
    expect(data.series.every((s) => !s.error)).toBe(true);
    expect(data.defaults).toEqual({ ...DEFAULT_THRESHOLDS, asOf: AS_OF });
    expect(data.synthetic.synthetic).toBe(true);
    expect(data.synthetic.label).toMatch(/^SYNTHETIC/);
    expect(data.synthetic.rows.every((r) => r.endOfDay === 0)).toBe(true);
    expect(data.holidays.SIFMA).toContain("2026-11-11");
  });

  test("FedInvest rows keep price, bid and ask as stored: bid/ask from 27 Nov, no price on 4 Dec", () => {
    const note = data.series.find((s) => s.id === "91282CJN2")!.observations;
    expect(note.find((o) => o.date === "2026-11-25")).toEqual({ date: "2026-11-25", price: 99.5625, bid: null, ask: null });
    expect(note.find((o) => o.date === "2026-11-27")).toEqual({ date: "2026-11-27", price: 99.34375, bid: 99.375, ask: 99.390625 });
    expect(note[note.length - 1]).toEqual({ date: "2026-12-04", price: null, bid: 99.21875, ask: 99.21875 });
  });

  test("a failing service marks each series unavailable instead of failing the page", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadValidation(failing);
    expect(d.series.every((s) => s.error === "down" && s.observations.length === 0)).toBe(true);
    expect(runChecks(d.series, d.defaults, d.holidays)).toEqual([]);
  });
});

describe("exceptions on the recorded data (default thresholds, as of 5 Dec 2026)", () => {
  test("the 20 exceptions, in page order", () => {
    expect(run("recorded").map(line)).toEqual([
      "critical missing EUR/USD 2026-12-04",
      "critical sourceOutage FedInvest 2026-12-04",
      "high missing EUR/USD 2026-09-07",
      "high missing EUR/USD 2026-07-03",
      "high missing EUR/USD 2026-06-19",
      "medium missing 912797TM9 2026-12-04",
      "medium missing 912810UP1 2026-12-04",
      "medium missing 91282CJN2 2026-12-04",
      "medium missing 91282CPJ4 2026-12-04",
      "medium spike 912797TM9 2026-11-27",
      "medium spike SPY 2026-11-05",
      "medium stale 91282CJN2 2026-08-20",
      "medium spike BTCUSD 2026-08-19",
      "medium spike EUR/USD 2026-07-30",
      "low bidAsk 91282CJN2 2026-12-04",
      "low bidAsk 91282CJN2 2026-12-02",
      "low bidAsk 91282CJN2 2026-11-30",
      "low duplicate 912797TM9 2026-10-28",
      "low duplicate 912797TM9 2026-07-29",
      "low duplicate 912797TM9 2026-06-10",
    ]);
  });

  test("the details: the FX feed stopped after 9 Oct; FedInvest had no end-of-day price on 4 Dec", () => {
    const xs = run("recorded");
    expect(xs[0]).toMatchObject({ from: "2026-10-12", message: "40 business days: no price stored (2026-10-12 to 2026-12-04)" });
    expect(xs[1].message).toBe(
      "FedInvest: 4 of 4 series missing, without a price, or zero (912797TM9, 91282CJN2, 91282CPJ4, 912810UP1)"
    );
    expect(xs.find((x) => x.rule === "stale")).toMatchObject({ from: "2026-08-14", value: 100.34375 });
    expect(xs.find((x) => x.seriesId === "SPY")!.message).toMatch(/^-4\.51% is 5\.6σ/);
    expect(countBySeverity(xs)).toEqual({ critical: 2, high: 3, medium: 9, low: 6 });
    expect(xs.some((x) => x.synthetic)).toBe(false);
  });

  test("thresholds change the list: k = 4 adds spikes, stale after 5 days drops the stale run", () => {
    const at = (t: Partial<typeof data.defaults>) => runChecks(data.series, { ...data.defaults, ...t }, data.holidays);
    expect(at({ spikeK: 4 }).filter((x) => x.rule === "spike").length).toBeGreaterThan(5);
    expect(at({ staleDays: 5 }).filter((x) => x.rule === "stale")).toEqual([]);
    expect(at({ asOf: "2026-12-03" }).filter((x) => x.rule === "sourceOutage")).toEqual([]);
  });
});

describe("the synthetic 27 Nov 2026 FedInvest case", () => {
  const synthetic = (id: ScenarioId) => run(id).filter((x) => x.synthetic).map(line);

  test("as published (END OF DAY = 0): four zero prices and a FedInvest outage, all marked synthetic", () => {
    expect(synthetic("published")).toEqual([
      "critical nonPositive 912797TM9 2026-11-27",
      "critical nonPositive 912810UP1 2026-11-27",
      "critical nonPositive 91282CJN2 2026-11-27",
      "critical nonPositive 91282CPJ4 2026-11-27",
      "critical sourceOutage FedInvest 2026-11-27",
    ]);
    expect(run("published")).toHaveLength(25);
  });

  test("as the loader stored it (nothing): four missing days and the outage, marked synthetic", () => {
    const xs = run("stored");
    expect(synthetic("stored")).toEqual([
      "critical sourceOutage FedInvest 2026-11-27",
      "high missing 912797TM9 2026-11-27",
      "high missing 912810UP1 2026-11-27",
      "high missing 91282CJN2 2026-11-27",
      "high missing 91282CPJ4 2026-11-27",
    ]);
    expect(xs).toHaveLength(25);
  });
});

describe("chart spec", () => {
  test("a Treasury chart: price, bid and ask lines, flag markers, shaded missing/outage days", () => {
    const s = data.series.find((x) => x.id === "91282CJN2")!;
    const spec = seriesSpec(s, run("recorded"));
    expect(spec.data.map((d) => d.name)).toEqual(["Price", "Bid", "Ask", "medium", "low"]);
    expect((spec.data[0].x as string[]).length).toBe(128); // 129 rows, 4 Dec has no price
    expect((spec.layout.shapes as unknown[]).length).toBe(2); // its 4 Dec quotes-only day + the 4 Dec outage
  });
});
