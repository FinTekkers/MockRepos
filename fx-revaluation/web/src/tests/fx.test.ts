// Quote conventions: X/USD pairs multiply, USD/X pairs divide.
import { describe, expect, test } from "vitest";
import { closeOn, describeFix, fxOn, FxMissingError, isInverted, parsePair, usdPerUnit } from "$lib/reval/fx";
import type { PairHistory } from "$lib/reval/types";

const pairs: PairHistory[] = [
  { pair: "EUR/USD", base: "EUR", quote: "USD", closes: [{ date: "2026-10-08", close: 1.12 }, { date: "2026-10-09", close: 1.1193 }] },
  { pair: "USD/JPY", base: "USD", quote: "JPY", closes: [{ date: "2026-10-09", close: 158.34 }] },
];

describe("usdPerUnit", () => {
  test("EUR/USD 1.1193: one EUR is 1.1193 USD", () => {
    expect(usdPerUnit("EUR", parsePair("EUR/USD"), 1.1193)).toBe(1.1193);
  });
  test("USD/JPY 158.34: one JPY is 1/158.34 USD, not 158.34", () => {
    expect(usdPerUnit("JPY", parsePair("USD/JPY"), 158.34)).toBeCloseTo(0.00631552355690287, 15);
    // 1,000,000 JPY ≈ 6,315.52 USD.
    expect(1_000_000 * usdPerUnit("JPY", parsePair("USD/JPY"), 158.34)).toBeCloseTo(6315.5235569, 6);
  });
  test("USD/CHF and USD/CAD invert; GBP/USD and AUD/USD do not", () => {
    expect(usdPerUnit("CHF", parsePair("USD/CHF"), 0.8)).toBe(1.25);
    expect(usdPerUnit("CAD", parsePair("USD/CAD"), 1.25)).toBe(0.8);
    expect(usdPerUnit("GBP", parsePair("GBP/USD"), 1.3229)).toBe(1.3229);
    expect(usdPerUnit("AUD", parsePair("AUD/USD"), 0.6979)).toBe(0.6979);
  });
  test("rejects the wrong pair and unusable rates", () => {
    expect(() => usdPerUnit("EUR", parsePair("USD/JPY"), 150)).toThrow(/not EUR's USD pair/);
    expect(() => usdPerUnit("EUR", parsePair("EUR/USD"), 0)).toThrow(/Unusable/);
    expect(() => usdPerUnit("EUR", parsePair("EUR/USD"), NaN)).toThrow(/Unusable/);
    expect(() => parsePair("EURUSD")).toThrow(/Not a currency pair/);
  });
  test("isInverted is true when USD is the base", () => {
    expect(isInverted(parsePair("USD/JPY"))).toBe(true);
    expect(isInverted(parsePair("EUR/USD"))).toBe(false);
  });
});

describe("closeOn", () => {
  const closes = [
    { date: "2026-10-05", close: 1 },
    { date: "2026-10-06", close: 2 },
    { date: "2026-10-09", close: 3 },
  ];
  test("exact date, a gap (the latest before), before the first, after the last", () => {
    expect(closeOn(closes, "2026-10-06")?.close).toBe(2);
    expect(closeOn(closes, "2026-10-08")?.close).toBe(2);
    expect(closeOn(closes, "2026-10-04")).toBeNull();
    expect(closeOn(closes, "2026-12-31")?.close).toBe(3);
    expect(closeOn([], "2026-10-06")).toBeNull();
  });
});

describe("fxOn", () => {
  test("USD is 1 with no pair", () => {
    expect(fxOn(pairs, "USD", "2026-10-09")).toMatchObject({ usdPerUnit: 1, pair: null, inverted: false });
  });
  test("a stale close keeps its own date", () => {
    const f = fxOn(pairs, "JPY", "2026-10-12");
    expect(f).toMatchObject({ pair: "USD/JPY", quoted: 158.34, inverted: true, date: "2026-10-09" });
    expect(describeFix(f)).toBe("1 ÷ USD/JPY 158.34");
    expect(describeFix(fxOn(pairs, "EUR", "2026-10-08"))).toBe("EUR/USD 1.12");
  });
  test("a missing pair or date is an FxMissingError", () => {
    expect(() => fxOn(pairs, "GBP", "2026-10-09")).toThrow(FxMissingError);
    expect(() => fxOn(pairs, "JPY", "2026-10-08")).toThrow(/No USD\/JPY close on or before/);
  });
});
