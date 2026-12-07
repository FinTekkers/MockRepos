/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * view model the page renders from it.
 *
 * Hand-checked (Python, decimal; see bond.test.ts for the method):
 *   2Y 91282CRU7 4 5/8% 31 Oct 2028: 18 Nov @ 99.6875 → 4.793423 %,
 *   25 Nov @ 100.03125 → 4.606190 %, change −18.723 bp.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch } from "$lib/server/grpc";
import { loadCurvePage } from "$lib/server/treasuries";
import { buildCurve, compareCurves, type Curve } from "$lib/curve/build";
import type { CurvePageData } from "$lib/curve/types";

let stop: () => void;
let data: CurvePageData;
let nov25: Curve;
let nov18: Curve;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  data = await loadCurvePage({ security: createSecuritySearch(addr), price: createPriceSearch(addr) });
  [nov25, nov18] = data.dates.map((d) => buildCurve(data.securities, d));
});
afterAll(() => stop?.());

describe("loadCurvePage", () => {
  test("reads the securities and both dates, newest first, with no error", () => {
    expect(data.error).toBeUndefined();
    expect(data.securities).toHaveLength(405);
    expect(data.dates.map((d) => [d.date, d.quotes.length])).toEqual([
      ["2026-11-25", 414],
      ["2026-11-18", 407],
    ]);
  });

  test("a dead server gives an error, not an exception", async () => {
    const dead = "127.0.0.1:1";
    const r = await loadCurvePage({ security: createSecuritySearch(dead), price: createPriceSearch(dead) });
    expect(r.error).toBeTruthy();
    expect(r.securities).toEqual([]);
  });
});

describe("buildCurve", () => {
  test("13 benchmarks and every usable security priced", () => {
    expect(nov25.benchmarks.map((b) => b.benchmark)).toEqual([
      "1M", "2M", "3M", "4M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y",
    ]);
    expect(nov25.securities).toHaveLength(400);
    expect(nov18.securities).toHaveLength(398);
  });

  test("the 2Y row matches the hand computation", () => {
    const two = nov25.benchmarks.find((b) => b.benchmark === "2Y")!;
    expect(two).toMatchObject({ cusip: "91282CRU7", clean: 100.03125 });
    expect(two.accrued).toBeCloseTo(0.319406, 6);
    expect(two.ytm).toBeCloseTo(0.0460619, 8);
  });

  test("bills carry a discount rate; notes do not", () => {
    expect(nov25.benchmarks[0].discount).toBeCloseTo(0.04060006, 8);
    expect(nov25.benchmarks[6].discount).toBeUndefined();
  });

  test("the tenor table: par close to the interpolated benchmark yields", () => {
    expect(nov25.tenors.map((t) => t.label)).toEqual(["3M", "6M", "1Y", "2Y", "3Y", "5Y", "7Y", "10Y", "20Y", "30Y"]);
    for (const t of nov25.tenors) expect(Math.abs(t.par - t.yield)).toBeLessThan(3e-4);
    expect(nov25.tenors[7].par).toBeCloseTo(0.04815, 4);
  });

  test("chart lines run to 30 years (forward starts to 29)", () => {
    expect(nov25.lines.zero.at(-1)!.t).toBe(30);
    expect(nov25.lines.par[0].t).toBe(0.25);
    expect(nov25.lines.forward.at(-1)!.t).toBe(29);
  });
});

describe("compareCurves", () => {
  const change = () => compareCurves(nov25, nov18);

  test("the 2Y note's yield change matches the hand computation", () => {
    const two = nov25.benchmarks.find((b) => b.benchmark === "2Y")!;
    expect(change().securities[two.uuid]).toBeCloseTo(-18.723, 3);
  });

  test("the curve rallied 19–27 bp from 2 to 30 years in the week", () => {
    const c = change();
    expect([c.from, c.to]).toEqual(["2026-11-18", "2026-11-25"]);
    for (const t of c.tenors.slice(3)) {
      expect(t.par).toBeLessThan(-18);
      expect(t.par).toBeGreaterThan(-28);
    }
  });

  test("securities priced on only one date have no change", () => {
    const c = change();
    expect(Object.keys(c.securities).length).toBeLessThan(nov25.securities.length);
  });
});
