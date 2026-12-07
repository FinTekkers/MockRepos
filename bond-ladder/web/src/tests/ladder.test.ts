/**
 * The ladder on the recorded 25 Nov 2026 FedInvest prices.
 *
 * Independent check (scripts/verify.py: reads data/'s summary fields, its
 * own schedules, ACT/ACT accrued and a secant IRR): $100,000, first rung
 * 2027, 5 rungs, equal par →
 *   rungs 91282CFZ9, 91282CDL2, 91282CMA6, 91282CJM4, 91282CLZ2 (each 30 Nov),
 *   $20,000 face each, cost $99,532.07, left over $467.93, IRR 4.614260 %,
 *   cash 2026 1,800 · 2027 23,600 · 2028 22,825 · 2029 22,525 · 2030 21,700 · 2031 20,825.
 */
import { describe, expect, test } from "vitest";
import {
  anniversary,
  buildLadder,
  cashInYear,
  equalCashWeights,
  irr,
  pickRung,
  validate,
  type LadderInput,
} from "$lib/ladder/ladder";
import { formatMoney } from "$lib/ladder/format";
import { pricedOn } from "$lib/curve/select";
import { byCusip, curveDate, securities } from "./fixtures";

const D = "2026-11-25";
const { quotes } = curveDate(D);
const priced = pricedOn(securities, quotes, D);
const base: LadderInput = { amount: 100_000, startYear: 2027, rungs: 5, sizing: "equal-par" };
const ladder = (over: Partial<LadderInput> = {}) => buildLadder(securities, quotes, D, { ...base, ...over });

describe("picking a rung", () => {
  test("closest to the anniversary in that year; same-day ties go to the highest yield", () => {
    // Three notes mature 30 Nov 2027: 91282CFZ9 4.6083 %, 91282CPL9 4.5868 %, 91282CAY7 4.5807 %.
    const p = pickRung(priced, 2027, D)!;
    expect(p.security.cusip).toBe("91282CFZ9");
    expect(p.ytm).toBeCloseTo(0.046083, 6);
    expect(priced.filter((x) => x.security.maturityDate === "2027-11-30")).toHaveLength(3);
  });

  test("this year: the bill maturing nearest 25 Nov (27 Nov 2026)", () => {
    expect(pickRung(priced, 2026, D)?.security.cusip).toBe("912797SU2");
  });

  test("no maturity that year → undefined; the longest bond matures in 2056", () => {
    expect(pickRung(priced, 2057, D)).toBeUndefined();
    expect(pickRung(priced, 2056, D)?.security.kind).toBe("bond");
  });

  test("anniversary, with 29 Feb → 28 Feb", () => {
    expect(anniversary(D, 2030)).toBe("2030-11-25");
    expect(anniversary("2028-02-29", 2029)).toBe("2029-02-28");
  });
});

describe("cash flows per security", () => {
  test("a 4 1/8% note: two coupons a year, principal + coupon in its final year", () => {
    const n = byCusip("91282CLZ2"); // 4 1/8 % 30 Nov 2031
    expect(cashInYear(n, D, 2026)).toBeCloseTo(2.0625, 12); // 30 Nov 2026 coupon
    expect(cashInYear(n, D, 2028)).toBeCloseTo(4.125, 12);
    expect(cashInYear(n, D, 2031)).toBeCloseTo(104.125, 12);
    expect(cashInYear(n, D, 2032)).toBe(0);
  });

  test("a bill pays 100 at maturity only", () => {
    expect(cashInYear(byCusip("912797SU2"), D, 2026)).toBe(100);
  });
});

describe("equal par (matches scripts/verify.py)", () => {
  const l = ladder();
  test("rungs, face and cost", () => {
    expect(l.rungs.map((r) => r.security.cusip)).toEqual(["91282CFZ9", "91282CDL2", "91282CMA6", "91282CJM4", "91282CLZ2"]);
    expect(l.rungs.every((r) => r.par === 20_000)).toBe(true);
    expect(l.cost).toBeCloseTo(99_532.07, 2);
    expect(l.leftover).toBeCloseTo(467.93, 2);
  });

  test("annual income: coupons + maturing principal per calendar year", () => {
    expect(l.years.map((y) => [y.year, Math.round(y.total * 100) / 100])).toEqual([
      [2026, 1800], [2027, 23600], [2028, 22825], [2029, 22525], [2030, 21700], [2031, 20825],
    ]);
    expect(l.years.map((y) => y.principal)).toEqual([0, 20000, 20000, 20000, 20000, 20000]);
    for (const y of l.years) expect(y.coupons + y.principal).toBeCloseTo(y.total, 9);
  });

  test("ladder yield (IRR) 4.614260 %; the flows at that rate are worth the cost", () => {
    expect(l.ladderYield).toBeCloseTo(0.0461426, 7);
    const pv = l.flows.reduce((s, f) => s + f.amount / (1 + l.ladderYield / 2) ** ((2 * (Date.parse(f.date) - Date.parse(D))) / 86_400_000 / 365), 0);
    expect(pv).toBeCloseTo(l.cost, 4);
  });

  test("the IRR sits within the rung yields (4.596 %–4.640 %)", () => {
    const ys = l.rungs.map((r) => r.ytm);
    expect(l.ladderYield).toBeGreaterThan(Math.min(...ys));
    expect(l.ladderYield).toBeLessThan(Math.max(...ys));
  });
});

describe("equal annual cash flow", () => {
  const l = ladder({ sizing: "equal-cash" });
  test("every rung year pays the same within the $100 rounding", () => {
    const totals = l.years.filter((y) => y.year >= 2027).map((y) => y.total);
    expect(Math.max(...totals) - Math.min(...totals)).toBeLessThan(100);
    expect(l.leftover).toBeGreaterThanOrEqual(0);
    expect(l.leftover).toBeLessThan(5 * 100);
  });

  test("the unrounded weights pay exactly 1 per rung year", () => {
    const secs = l.rungs.map((r) => r.security);
    const years = l.rungs.map((r) => r.year);
    const w = equalCashWeights(secs, years, D);
    for (const y of years) {
      const cash = secs.reduce((s, t, i) => s + (w[i] * cashInYear(t, D, y)) / 100, 0);
      expect(cash).toBeCloseTo(1, 12);
    }
    expect(w[w.length - 1]).toBeGreaterThan(w[0]); // later rungs carry more face
  });

  test("impossible when later coupons alone exceed the target", () => {
    // Synthetic: a 300 % note maturing 31 Jan 2031 pays 250 per 100 in 2031
    // (one coupon + principal) but 300 in 2027, more than the target.
    const hi = { ...byCusip("91282CLZ2"), uuid: "x", coupon: 300, maturityDate: "2031-01-31" };
    expect(() => equalCashWeights([byCusip("91282CFZ9"), hi], [2027, 2031], D)).toThrow(/not possible/);
  });

  test("a 30-rung ladder from 2027 still works (weights all positive)", () => {
    const big = ladder({ sizing: "equal-cash", rungs: 30, amount: 1_000_000 });
    expect(big.rungs).toHaveLength(30);
    expect(big.rungs.every((r) => r.par > 0)).toBe(true);
  });
});

describe("one rung and the IRR", () => {
  test("a single note: ladder yield ≈ its street yield (within 0.1 bp)", () => {
    const l = ladder({ rungs: 1, amount: 10_000 });
    expect(l.rungs[0].par).toBe(9_800);
    expect(Math.abs(l.ladderYield - l.rungs[0].ytm)).toBeLessThan(1e-5);
  });

  test("irr: 100 today for 105 in a year is 2·(√1.05 − 1)", () => {
    expect(irr([{ date: "2027-01-01", amount: -100 }, { date: "2028-01-01", amount: 105 }], "2027-01-01")).toBeCloseTo(
      2 * (Math.sqrt(1.05) - 1),
      12
    );
  });
});

describe("inputs", () => {
  test("validate catches bad inputs", () => {
    expect(validate(base, D)).toEqual([]);
    expect(validate({ ...base, amount: 50 }, D)).toEqual(["Invest at least $100"]);
    expect(validate({ ...base, rungs: 0 }, D)).toHaveLength(1);
    expect(validate({ ...base, rungs: 31 }, D)).toHaveLength(1);
    expect(validate({ ...base, rungs: 2.5 }, D)).toHaveLength(1);
    expect(validate({ ...base, startYear: 2025 }, D)).toEqual(["The first rung cannot be before 2026"]);
  });

  test("buildLadder throws on bad input and on a year with no maturity", () => {
    expect(() => ladder({ amount: 0 })).toThrow(/at least/);
    expect(() => ladder({ startYear: 2050, rungs: 10 })).toThrow("No priced Treasury matures in 2057");
  });

  test("formatMoney", () => {
    expect(formatMoney(99532.071)).toBe("$99,532.07");
    expect(formatMoney(25000, true)).toBe("$25k");
    expect(formatMoney(1_500_000, true)).toBe("$1.5M");
    expect(formatMoney(-5)).toBe("−$5.00");
  });
});
