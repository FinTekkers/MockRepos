/**
 * Covered interest parity. Expected values were worked out by hand (and
 * checked with Python's decimal module):
 *
 *   EUR/USD  S 1.1600, EUR 2.00% A/360, USD 4.00% A/360, 92 days
 *            F = 1.16 × (1 + 0.04·92/360) / (1 + 0.02·92/360) = 1.165898740
 *            points = +58.987
 *   GBP/USD  S 1.3000, GBP 3.75% A/365, USD 4.00% A/360, 181 days
 *            F = 1.301933826, points = +19.338
 *   USD/JPY  S 150.00, USD 4.00% A/360, JPY 0.75% A/360, 365 days
 *            F = 145.249933, points (×100) = −475.007
 *   EUR/USD  ON, −2 days: F = 1.159871097, points = −1.289
 *   AUD/CAD  S 0.6500, both A/365, AUD 3.60%, CAD 2.25%, 30 days
 *            F = 0.649280895, points = −7.191
 */
import { describe, expect, test } from "vitest";
import { dayCountBasis, pipFactor, spotLag } from "$lib/fx/currencies";
import { closeOn, depositRate, forwardOutright, forwardPoints } from "$lib/fx/forwards";
import type { DepositRates } from "$lib/fx/types";

describe("conventions", () => {
  test("ACT/365 for GBP, AUD, CAD; ACT/360 otherwise", () => {
    expect(["GBP", "AUD", "CAD"].map((c) => dayCountBasis(c as "GBP"))).toEqual([365, 365, 365]);
    expect(["USD", "EUR", "JPY", "CHF"].map((c) => dayCountBasis(c as "USD"))).toEqual([360, 360, 360, 360]);
  });
  test("pip factor 100 for a JPY quote, else 10,000", () => {
    expect(pipFactor("JPY")).toBe(100);
    expect(pipFactor("USD")).toBe(10_000);
    expect(pipFactor("CHF")).toBe(10_000);
  });
  test("spot is T+1 for USD/CAD either way round, else T+2", () => {
    expect(spotLag("USD", "CAD")).toBe(1);
    expect(spotLag("CAD", "USD")).toBe(1);
    expect(spotLag("EUR", "CAD")).toBe(2);
    expect(spotLag("EUR", "USD")).toBe(2);
  });
});

describe("forwardOutright / forwardPoints", () => {
  const cases = [
    { name: "EUR/USD 92d", s: 1.16, b: "EUR", q: "USD", rb: 0.02, rq: 0.04, d: 92, f: 1.165898739774486, pts: 58.98739774486 },
    { name: "GBP/USD 181d (GBP ACT/365)", s: 1.3, b: "GBP", q: "USD", rb: 0.0375, rq: 0.04, d: 181, f: 1.3019338256994176, pts: 19.338256994176 },
    { name: "USD/JPY 365d (pips ×100)", s: 150, b: "USD", q: "JPY", rb: 0.04, rq: 0.0075, d: 365, f: 145.24993326214629, pts: -475.00667378537 },
    { name: "EUR/USD ON, −2 days", s: 1.16, b: "EUR", q: "USD", rb: 0.02, rq: 0.04, d: -2, f: 1.159871096788532, pts: -1.2890321146794 },
    { name: "AUD/CAD 30d (both ACT/365)", s: 0.65, b: "AUD", q: "CAD", rb: 0.036, rq: 0.0225, d: 30, f: 0.6492808948863636, pts: -7.1910511363636 },
  ] as const;
  for (const c of cases) {
    test(c.name, () => {
      const f = forwardOutright(c.s, c.b, c.q, c.rb, c.rq, c.d);
      expect(f).toBeCloseTo(c.f, 12);
      expect(forwardPoints(f, c.s, c.q)).toBeCloseTo(c.pts, 8);
    });
  }

  test("equal rates on the same basis give zero points; 0 days gives spot", () => {
    expect(forwardOutright(1.1, "EUR", "USD", 0.03, 0.03, 180)).toBeCloseTo(1.1, 14);
    expect(forwardOutright(1.1, "EUR", "USD", 0.01, 0.05, 0)).toBe(1.1);
  });

  test("the higher-yielding currency trades at a forward discount", () => {
    // USD yields more than JPY: USD/JPY forward points are negative.
    expect(forwardOutright(150, "USD", "JPY", 0.04, 0.0075, 90)).toBeLessThan(150);
  });
});

describe("closeOn / depositRate", () => {
  const sofr = [
    { date: "2026-10-07", close: 3.88 },
    { date: "2026-10-08", close: 3.87 },
    { date: "2026-10-13", close: 3.9 },
  ];
  const table: DepositRates = {
    illustrative: true,
    note: "test",
    rates: { EUR: { ON: 1.9, "3M": 1.96 } },
  };

  test("closeOn takes the latest close on or before the date", () => {
    expect(closeOn(sofr, "2026-10-08")?.close).toBe(3.87);
    expect(closeOn(sofr, "2026-10-12")?.close).toBe(3.87);
    expect(closeOn(sofr, "2026-10-01")).toBeUndefined();
  });

  test("USD is the SOFR fixing, flat for every tenor", () => {
    expect(depositRate("USD", "1Y", "2026-10-12", sofr, table)).toEqual({ rate: 0.0387, source: "SOFR 2026-10-08" });
  });

  test("others come from the illustrative table; TN falls back to ON", () => {
    expect(depositRate("EUR", "3M", "2026-10-12", sofr, table)?.rate).toBeCloseTo(0.0196, 12);
    expect(depositRate("EUR", "TN", "2026-10-12", sofr, table)?.rate).toBeCloseTo(0.019, 12);
    expect(depositRate("EUR", "6M", "2026-10-12", sofr, table)).toBeUndefined();
    expect(depositRate("GBP", "3M", "2026-10-12", sofr, table)).toBeUndefined();
  });
});
