/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * attribution the page renders for its default dates: the first and last
 * recorded FX closes, 14 Oct 2025 → 9 Oct 2026.
 *
 * Expected values computed independently with Python `decimal` (40 digits)
 * straight from data/book.json, data/local-prices.json and the quoted
 * closes (EUR/USD 1.1608 → 1.1193, USD/JPY 151.77 → 158.34, …):
 *
 *   JPY-EQ: 3,000 sh, 3,000 → 5,073 JPY; X = 1/151.77 → 1/158.34
 *     local  = 6,219,000 / 151.77                    = 40,976.477565
 *     FX     = 9,000,000 × (1/158.34 − 1/151.77)     = −2,460.544956
 *     cross  = 6,219,000 × (1/158.34 − 1/151.77)     = −1,700.236564
 *   EUR: local 42,253.12, FX −24,485.00, cross −1,510.60, total 16,257.52
 *   Book MV 2,317,894.358450 → 2,426,477.239397 USD
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { loadReval, FX_PAIRS } from "$lib/server/reval";
import { attribute } from "$lib/reval/attribution";
import type { RevalPageData } from "$lib/reval/types";

let stop: () => void;
let data: RevalPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadReval(searches);
});
afterAll(() => stop?.());

describe("loadReval", () => {
  test("reads every pair over gRPC, with no errors, and the illustrative book", () => {
    expect(data.pairs.map((p) => p.pair)).toEqual([...FX_PAIRS]);
    for (const p of data.pairs) {
      expect(p.error).toBeUndefined();
      expect(p.closes).toHaveLength(249);
    }
    expect([data.earliestDate, data.latestDate]).toEqual(["2025-10-14", "2026-10-09"]);
    expect(data.book.illustrative).toBe(true);
    expect(data.localPrices.illustrative).toBe(true);
    expect(data.book.positions).toHaveLength(14);
  });

  test("a failing service marks the pairs unavailable instead of failing the page", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadReval(failing);
    expect(d.pairs.every((p) => p.error === "down" && p.closes.length === 0)).toBe(true);
    expect(d.latestDate).toBeNull();
    expect(() => attribute(d.book, d.localPrices, d.pairs, "2026-01-02", "2026-02-02")).toThrow(
      /No USD pair|No .* close/
    );
  });
});

describe("attribution on the recorded closes (14 Oct 2025 → 9 Oct 2026)", () => {
  const run = () => attribute(data.book, data.localPrices, data.pairs, "2025-10-14", "2026-10-09");

  test("JPY equity matches the hand computation (USD/JPY inverted)", () => {
    const j = run().positions.find((p) => p.position.id === "JPY-EQ")!;
    expect(j.v0.fx).toMatchObject({ pair: "USD/JPY", quoted: 151.77, inverted: true });
    expect(j.local).toBeCloseTo(40976.477565, 5);
    expect(j.fx).toBeCloseTo(-2460.544956, 5);
    expect(j.cross).toBeCloseTo(-1700.236564, 5);
  });

  test("by currency matches Python decimal", () => {
    const want: Record<string, [number, number, number, number]> = {
      USD: [116560, 0, 0, 116560],
      EUR: [42253.12, -24485, -1510.6, 16257.52],
      GBP: [-46623.5, -1932, 322, -48233.5],
      JPY: [40976.477565, -7928.422635, -1700.236564, 31347.818365],
      CHF: [-4868.913858, -3582.426156, 174.643275, -8276.696739],
      CAD: [-7079.267858, -2708.446284, 113.117462, -9674.59668],
      AUD: [-103.872, 10714, -7.792, 10602.336],
    };
    const a = run();
    expect(a.byCurrency.map((c) => c.currency)).toEqual(Object.keys(want));
    for (const c of a.byCurrency) {
      const [local, fx, cross, total] = want[c.currency];
      expect(c.local, `${c.currency} local`).toBeCloseTo(local, 5);
      expect(c.fx, `${c.currency} fx`).toBeCloseTo(fx, 5);
      expect(c.cross, `${c.currency} cross`).toBeCloseTo(cross, 5);
      expect(c.total, `${c.currency} total`).toBeCloseTo(total, 5);
    }
    expect(a.total.mv0).toBeCloseTo(2317894.35845, 4);
    expect(a.total.mv1).toBeCloseTo(2426477.239397, 4);
    expect(a.notes).toEqual([]);
  });

  test("a weekend date uses Friday's closes and notes it", () => {
    const a = attribute(data.book, data.localPrices, data.pairs, "2026-10-02", "2026-10-11");
    expect(a.notes).toContain("EUR/USD: no close on 2026-10-11; using 2026-10-09.");
  });
});
