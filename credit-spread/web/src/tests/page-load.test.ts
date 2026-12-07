/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * spread history the page renders from it.
 *
 * Independent check (scripts/verify.py: its own dates, 30/360 and ACT/ACT
 * schedules and a secant solver) for 25 Nov 2026, clean 81.744:
 *   accrued 4.470833, yield 16.267744 %, 3Y 4.590402 %, 5Y 4.620392 %,
 *   Treasury at maturity 4.598707 %, G 1166.9036 bp, Z 1166.9291 bp.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch } from "$lib/server/grpc";
import { loadSpreadPage } from "$lib/server/spreads";
import { spreadHistory, toBp, type SpreadHistory } from "$lib/spread/spread";
import type { SpreadPageData } from "$lib/curve/types";

let stop: () => void;
let data: SpreadPageData;
let h: SpreadHistory;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  data = await loadSpreadPage({ security: createSecuritySearch(addr), price: createPriceSearch(addr) });
  h = spreadHistory(data.bond!, data.closes, data.securities, data.dates);
});
afterAll(() => stop?.());

describe("loadSpreadPage", () => {
  test("the bond, 65 closes, 77 Treasuries and one price day per close", () => {
    expect(data.error).toBeUndefined();
    expect(data.bond?.isin).toBe("USU2069EAA83");
    expect(data.closes).toHaveLength(65);
    expect(data.securities).toHaveLength(77);
    expect(data.dates.map((d) => d.date)).toEqual(data.closes.map((c) => c.date));
  });

  test("a dead server gives an error, not an exception", async () => {
    const dead = "127.0.0.1:1";
    const r = await loadSpreadPage({ security: createSecuritySearch(dead), price: createPriceSearch(dead) });
    expect(r.error).toBeTruthy();
    expect(r.bond).toBeNull();
  });
});

describe("spreadHistory on the recorded dates", () => {
  test("62 days; the three FedInvest holidays are skipped", () => {
    expect(h.rows).toHaveLength(62);
    expect(h.skipped).toEqual([
      { date: "2026-09-07", reason: "no Treasury prices" },
      { date: "2026-10-12", reason: "no Treasury prices" },
      { date: "2026-11-11", reason: "0 of 13 benchmarks priced" },
    ]);
  });

  test("25 Nov matches the independent Python check", () => {
    const r = h.rows.at(-1)!;
    expect(r.date).toBe("2026-11-25");
    expect(r.accrued).toBeCloseTo(4.470833, 6);
    expect(r.ytm).toBeCloseTo(0.16267744, 8);
    expect(r.treasuryYield).toBeCloseTo(0.04598707, 8);
    expect(toBp(r.gSpread)).toBeCloseTo(1166.9036, 3);
    expect(toBp(r.zSpread)).toBeCloseTo(1166.9291, 3);
  });

  test("the 25 Nov curve is yield-curve's (2Y 91282CRU7 at 4.606190 %)", () => {
    const two = h.curves.at(-1)!.benchmarks.find((b) => b.label === "2Y")!;
    expect(two.cusip).toBe("91282CRU7");
    expect(two.ytm).toBeCloseTo(0.0460619, 7);
  });

  test("every Z-spread reprices the bond to its dirty price", () => {
    for (const r of h.rows) expect(Math.abs(r.repriced - r.dirty)).toBeLessThan(1e-9);
  });

  test("G and Z agree within 10 bp every day; Z widened ~500 bp from 27 Aug", () => {
    for (const r of h.rows) expect(Math.abs(toBp(r.zSpread - r.gSpread))).toBeLessThan(10);
    const [first, last] = [h.rows[0], h.rows.at(-1)!];
    expect(first.date).toBe("2026-08-27");
    expect(toBp(first.zSpread)).toBeCloseTo(668.5, 0);
    expect(toBp(last.zSpread - first.zSpread)).toBeCloseTo(498.4, 0);
  });
});
