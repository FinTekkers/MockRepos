/**
 * Cross rates through USD: direct pairs, inversion and triangulation, with
 * round numbers so the expected values can be checked by hand.
 */
import { describe, expect, test } from "vitest";
import { crossRate, CrossRateError } from "$lib/fx/cross";
import { marketPair } from "$lib/fx/currencies";
import type { UsdPairRate } from "$lib/fx/types";

const D = "2026-10-09";
const PAIRS: UsdPairRate[] = [
  { base: "EUR", quote: "USD", rate: 1.2, date: D },
  { base: "GBP", quote: "USD", rate: 1.5, date: D },
  { base: "USD", quote: "JPY", rate: 150, date: D },
  { base: "USD", quote: "CHF", rate: 0.8, date: D },
  { base: "AUD", quote: "USD", rate: 0.64, date: D },
];

describe("crossRate", () => {
  test("a recorded pair comes back as recorded", () => {
    expect(crossRate("EUR", "USD", PAIRS)).toMatchObject({ rate: 1.2, formula: "EUR/USD" });
    expect(crossRate("USD", "JPY", PAIRS)).toMatchObject({ rate: 150, formula: "USD/JPY" });
  });

  test("inversion: USD/EUR = 1 ÷ EUR/USD, JPY/USD = 1 ÷ USD/JPY", () => {
    const usdEur = crossRate("USD", "EUR", PAIRS);
    expect(usdEur.rate).toBeCloseTo(1 / 1.2, 12);
    expect(usdEur.formula).toBe("1 ÷ EUR/USD");
    expect(crossRate("JPY", "USD", PAIRS).rate).toBeCloseTo(1 / 150, 12);
  });

  test("EUR/JPY = EUR/USD × USD/JPY", () => {
    const c = crossRate("EUR", "JPY", PAIRS);
    expect(c.rate).toBeCloseTo(180, 10);
    expect(c.formula).toBe("EUR/USD × USD/JPY");
    expect(c.legs.map((l) => `${l.base}/${l.quote}`)).toEqual(["EUR/USD", "USD/JPY"]);
  });

  test("EUR/GBP = EUR/USD ÷ GBP/USD", () => {
    const c = crossRate("EUR", "GBP", PAIRS);
    expect(c.rate).toBeCloseTo(0.8, 12);
    expect(c.formula).toBe("EUR/USD ÷ GBP/USD");
  });

  test("CHF/JPY = USD/JPY ÷ USD/CHF; JPY/EUR inverts both legs", () => {
    const chfJpy = crossRate("CHF", "JPY", PAIRS);
    expect(chfJpy.rate).toBeCloseTo(187.5, 10);
    expect(chfJpy.formula).toBe("USD/JPY ÷ USD/CHF");
    const jpyEur = crossRate("JPY", "EUR", PAIRS);
    expect(jpyEur.rate).toBeCloseTo(1 / 180, 14);
    expect(jpyEur.formula).toBe("1 ÷ (USD/JPY × EUR/USD)");
  });

  test("a cross and its inverse multiply to 1", () => {
    const a = crossRate("GBP", "AUD", PAIRS).rate;
    const b = crossRate("AUD", "GBP", PAIRS).rate;
    expect(a).toBeCloseTo(1.5 / 0.64, 12);
    expect(a * b).toBeCloseTo(1, 14);
  });

  test("triangulation is consistent: EUR/JPY = EUR/GBP × GBP/JPY", () => {
    const direct = crossRate("EUR", "JPY", PAIRS).rate;
    const via = crossRate("EUR", "GBP", PAIRS).rate * crossRate("GBP", "JPY", PAIRS).rate;
    expect(via).toBeCloseTo(direct, 10);
  });

  test("a missing USD pair or a same-currency pair is an error", () => {
    expect(() => crossRate("EUR", "CAD", PAIRS)).toThrow(CrossRateError);
    expect(() => crossRate("EUR", "EUR", PAIRS)).toThrow(/not a pair/);
  });
});

describe("marketPair", () => {
  test("puts the higher-priority currency first", () => {
    expect(marketPair("JPY", "EUR")).toEqual(["EUR", "JPY"]);
    expect(marketPair("USD", "GBP")).toEqual(["GBP", "USD"]);
    expect(marketPair("USD", "CAD")).toEqual(["USD", "CAD"]);
  });
});
