/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * page's default view: 31 Aug – 30 Nov 2026, observation shift 2, on
 * 10,000,000 (figures checked in Python, see sofr.test.ts).
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch } from "$lib/server/closes";
import { loadSofr } from "$lib/server/sofr";
import { compound, interest, toSeries } from "$lib/sofr/sofr";
import type { SofrPageData } from "$lib/sofr/types";

let stop: () => void;
let data: SofrPageData;
let addr: string;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  addr = `127.0.0.1:${port}`;
  data = await loadSofr({ security: createSecuritySearch(addr), price: createPriceSearch(addr) });
});
afterAll(() => stop?.());

describe("loadSofr", () => {
  test("reads all 501 fixings, oldest first, with no error", () => {
    expect(data.error).toBeUndefined();
    expect(data.fixings).toHaveLength(501);
    expect(data.fixings[0]).toEqual({ date: "2024-12-02", close: 4.64 });
    expect(data.fixings.at(-1)).toEqual({ date: "2026-12-04", close: 3.91 });
  });

  test("the default view's compounded rate and interest", () => {
    const r = compound(toSeries(data.fixings), "2026-08-31", "2026-11-30", { method: "shift", lag: 2 });
    if (!r.ok) throw new Error(r.error);
    expect(r.rate).toBeCloseTo(0.03856391454783869, 13);
    expect(interest(10_000_000, r)).toBeCloseTo(97481.006218, 5);
    expect(r.rows).toHaveLength(61);
  });

  test("a dead server gives an error, not an exception", async () => {
    const dead = "127.0.0.1:1";
    const r = await loadSofr({ security: createSecuritySearch(dead), price: createPriceSearch(dead) });
    expect(r.error).toBeTruthy();
    expect(r.fixings).toEqual([]);
  });
});
