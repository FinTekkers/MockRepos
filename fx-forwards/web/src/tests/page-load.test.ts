/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * view model the page renders from it (buildQuote) for the default trade
 * date, 9 Oct 2026, the last recorded close.
 *
 *   EUR/USD 1.1193, USD/JPY 158.34, GBP/USD 1.3229, SOFR 3.87%
 *   EUR/JPY = 1.1193 × 158.34 = 177.229962
 *   EUR/GBP = 1.1193 ÷ 1.3229 = 0.846095699
 *   EUR/USD 3M: spot Tue 13 Oct → Wed 13 Jan 2027, 92 days, EUR 1.96%
 *     F = 1.1193 × (1 + 0.0387·92/360) / (1 + 0.0196·92/360) = 1.124736198
 *     points = +54.362
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { loadFx, FX_PAIRS } from "$lib/server/fx";
import { buildQuote, type Quote } from "$lib/fx/quote";
import type { FxPageData } from "$lib/fx/types";

let stop: () => void;
let data: FxPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadFx(searches);
});
afterAll(() => stop?.());

const quote = (base: string, q: string, tradeDate = data.latestDate!) => {
  const r = buildQuote({
    base: base as "EUR",
    quote: q as "USD",
    tradeDate,
    pairs: data.pairs,
    sofr: data.sofr.closes,
    holidays: data.holidays,
    depositRates: data.depositRates,
  });
  if (!r.ok) throw new Error(r.error);
  return r as Quote;
};

describe("loadFx", () => {
  test("reads every pair and SOFR, with no errors", () => {
    expect(data.pairs.map((p) => p.pair)).toEqual([...FX_PAIRS]);
    for (const p of data.pairs) {
      expect(p.error).toBeUndefined();
      expect(p.closes).toHaveLength(249);
    }
    expect(data.sofr.error).toBeUndefined();
    expect(data.sofr.closes.length).toBeGreaterThan(249);
    expect([data.earliestDate, data.latestDate]).toEqual(["2025-10-14", "2026-10-09"]);
  });

  test("brings the static calendars and the illustrative rates", () => {
    expect(Object.keys(data.holidays).sort()).toEqual(["AUD", "CAD", "CHF", "EUR", "GBP", "JPY", "USD"]);
    expect(data.depositRates.illustrative).toBe(true);
    expect(data.depositRates.rates.USD).toBeUndefined();
  });

  test("a failing service marks the series unavailable instead of failing the page", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadFx(failing);
    expect(d.pairs.every((p) => p.error === "down" && p.closes.length === 0)).toBe(true);
    expect(d.sofr.error).toBe("down");
    expect(d.latestDate).toBeNull();
  });
});

describe("buildQuote on the recorded data (9 Oct 2026)", () => {
  test("EUR/USD: spot, spot date, 3M points by CIP", () => {
    const q = quote("EUR", "USD");
    expect(q.spot.rate).toBe(1.1193);
    expect(q.spotDate).toBe("2026-10-13");
    const m3 = q.rows.find((r) => r.tenor === "3M")!;
    expect([m3.valueDate, m3.days]).toEqual(["2027-01-13", 92]);
    expect(m3.rateQuote).toEqual({ rate: 0.0387, source: "SOFR 2026-10-09" });
    expect(m3.outright!).toBeCloseTo(1.1247361983531379, 12);
    expect(m3.points!).toBeCloseTo(54.36198353137911, 8);
    // Tomorrow is spot (Mon 12 Oct is a USD holiday): no TN.
    expect(q.rows.find((r) => r.tenor === "TN")?.valueDate).toBeNull();
    expect(q.calendars).toEqual(["TARGET (EUR)", "New York (USD)"]);
    expect(q.notes).toEqual([]);
  });

  test("EUR/JPY cross: triangulated spot, JPY holiday pushes spot to 14 Oct", () => {
    const q = quote("EUR", "JPY");
    expect(q.spot.rate).toBeCloseTo(177.229962, 9);
    expect(q.spot.formula).toBe("EUR/USD × USD/JPY");
    expect(q.spotDate).toBe("2026-10-14");
    expect(q.skipped).toContainEqual({ date: "2026-10-12", currency: "JPY", name: "Sports Day" });
    expect(q.calendars).toEqual(["TARGET (EUR)", "Tokyo (JPY)", "New York (USD)"]);
    // EUR yields more than JPY here: the EUR/JPY forward is at a discount.
    expect(q.rows.find((r) => r.tenor === "1Y")!.points!).toBeLessThan(0);
  });

  test("EUR/GBP cross", () => {
    expect(quote("EUR", "GBP").spot.rate).toBeCloseTo(0.84609569884345, 12);
  });

  test("USD/CAD is T+1; a trade date with no close uses the last one and says so", () => {
    expect(quote("USD", "CAD").spotDate).toBe("2026-10-13");
    const sat = quote("EUR", "USD", "2026-10-10");
    expect(sat.notes[0]).toMatch(/no close on 2026-10-10; using 2026-10-09/);
    expect(sat.rows[0]).toMatchObject({ tenor: "ON", valueDate: null });
  });

  test("errors: same currency, or a date before the first close", () => {
    const base = { pairs: data.pairs, sofr: data.sofr.closes, holidays: data.holidays, depositRates: data.depositRates };
    expect(buildQuote({ ...base, base: "EUR", quote: "EUR", tradeDate: "2026-10-09" })).toEqual({
      ok: false,
      error: "Pick two different currencies.",
    });
    expect(buildQuote({ ...base, base: "EUR", quote: "USD", tradeDate: "2025-01-02" }).ok).toBe(false);
  });
});
