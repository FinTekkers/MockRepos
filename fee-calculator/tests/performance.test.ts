// Performance fee: high-water mark, hurdles, catch-up, crystallisation,
// against hand-worked examples and an independent second computation.
import { describe, expect, test } from "vitest";
import { Dec } from "../src/money.js";
import { EQUALISATION_NOTE, feeOn, parsePerformanceTerms, performanceFee } from "../src/performance.js";
import { path, sample } from "./helpers.js";

const terms = (b: Record<string, unknown>) => parsePerformanceTerms({ rate: "0.20", ...b });
const fees = (r: { periods: { fee: string }[] }) => r.periods.map((p) => p.fee);

describe("high-water mark is not reset after a loss year", () => {
  // Gross path 100 -> 120 -> 108 -> 124.2 ($m): +20%, -10%, +15%.
  const r = performanceFee(sample("loss-then-recovery"), terms({}));
  test("year 1: 20% x (120 - 100) = 4.0m; NAV 116m becomes the HWM", () => {
    expect(r.periods[0]).toMatchObject({ navBeforeFee: "120000000.00", fee: "4000000.00", endNav: "116000000.00", highWaterMarkAfter: "116000000.00" });
  });
  test("year 2: -10% takes NAV to 116 x 0.9 = 104.4m; no fee, HWM stays 116m", () => {
    expect(r.periods[1]).toMatchObject({ navBeforeFee: "104400000.00", fee: "0.00", highWaterMark: "116000000.00", highWaterMarkAfter: "116000000.00" });
  });
  test("year 3: +15% gives 120.06m; fee only on the 4.06m above the old HWM = 812,000", () => {
    expect(r.periods[2]).toMatchObject({ navBeforeFee: "120060000.00", profitOverHwm: "4060000.00", fee: "812000.00", endNav: "119248000.00" });
    // A HWM reset to 104.4m would have charged 20% x 15.66m = 3,132,000.
    expect(r.totalFee).toBe("4812000.00");
    expect([r.finalNav, r.finalHighWaterMark]).toEqual(["119248000.00", "119248000.00"]);
  });
  test("a starting highWaterMark above the first NAV is honoured", () => {
    expect(fees(performanceFee(sample("loss-then-recovery"), terms({ highWaterMark: "125000000" })))).toEqual(["0.00", "0.00", "0.00"]);
  });
});

describe("hurdles: hard vs soft, with and without catch-up (8% hurdle, 20% rate)", () => {
  // One 365-day year, +9%: profit 9m, hurdle 100m x 8% = 8m, excess 1m.
  const nine = sample("hurdle-year");
  test("no hurdle: 20% x 9m = 1.8m", () => {
    expect(performanceFee(nine, terms({})).totalFee).toBe("1800000.00");
  });
  test("hard hurdle: 20% x (9m - 8m) = 200,000", () => {
    const r = performanceFee(nine, terms({ hurdle: { type: "hard", rate: "0.08" } }));
    expect(r.periods[0]).toMatchObject({ hurdleAmount: "8000000.00", hurdleNav: "108000000.00", fee: "200000.00" });
  });
  test("soft hurdle: beaten, so 20% x all 9m = 1.8m", () => {
    expect(performanceFee(nine, terms({ hurdle: { type: "soft", rate: "0.08" } })).totalFee).toBe("1800000.00");
  });
  test("soft + 100% catch-up: manager takes the 1m above the hurdle (still short of 1.8m)", () => {
    const r = performanceFee(nine, terms({ hurdle: { type: "soft", rate: "0.08" }, catchUp: "1" }));
    expect(r.periods[0]).toMatchObject({ fee: "1000000.00", reason: expect.stringMatching(/in catch-up/) });
  });
  test("soft + 50% catch-up: 0.5 x 1m = 500,000", () => {
    expect(performanceFee(nine, terms({ hurdle: { type: "soft", rate: "0.08" }, catchUp: "0.5" })).totalFee).toBe("500000.00");
  });
  test("+20% year: hard 2.4m, soft 4.0m, soft + full catch-up caught up at 4.0m", () => {
    const up = path(["2024-12-31", "100000000"], ["2025-12-31", "120000000"]);
    expect(performanceFee(up, terms({ hurdle: { type: "hard", rate: "0.08" } })).totalFee).toBe("2400000.00");
    expect(performanceFee(up, terms({ hurdle: { type: "soft", rate: "0.08" } })).totalFee).toBe("4000000.00");
    const cu = performanceFee(up, terms({ hurdle: { type: "soft", rate: "0.08" }, catchUp: "1" }));
    expect(cu.periods[0]).toMatchObject({ fee: "4000000.00", reason: expect.stringMatching(/caught up/) });
  });
  test("+7% year: below the hurdle, no fee under any rule", () => {
    const seven = path(["2024-12-31", "100000000"], ["2025-12-31", "107000000"]);
    for (const type of ["hard", "soft"]) expect(performanceFee(seven, terms({ hurdle: { type, rate: "0.08" } })).totalFee).toBe("0.00");
  });
  test("feeOn: the soft-hurdle cliff vs the catch-up's smooth path", () => {
    const t = terms({ hurdle: { type: "soft", rate: "0.08" } });
    const hwm = new Dec(100);
    const H = new Dec(8);
    expect(feeOn(new Dec("108.01"), hwm, H, t).fee.toFixed(3)).toBe("1.602");
    const c = terms({ hurdle: { type: "soft", rate: "0.08" }, catchUp: "1" });
    expect(feeOn(new Dec("108.01"), hwm, H, c).fee.toFixed(3)).toBe("0.010");
  });
});

describe("crystallisation and accrual", () => {
  test("quarterly crystallisation, hard 5% hurdle on monthly-2y matches the Python Decimal second computation", () => {
    const r = performanceFee(sample("monthly-2y"), terms({ crystallisation: "quarterly", hurdle: { type: "hard", rate: "0.05" } }));
    expect(r.periods.map((p) => p.period)).toEqual(["2024-Q1", "2024-Q2", "2024-Q3", "2024-Q4", "2025-Q1", "2025-Q2", "2025-Q3", "2025-Q4"]);
    expect(fees(r)).toEqual(["590479.29", "0.00", "0.00", "403048.76", "0.00", "0.00", "0.00", "1038267.65"]);
    expect([r.totalFee, r.finalNav, r.finalHighWaterMark]).toEqual(["2031795.70", "112022034.01", "112022034.01"]);
    // Q1 2024 hurdle by hand: 100m x 5% x 91/365 = 1,246,575.34
    expect(r.periods[0].hurdleAmount).toBe("1246575.34");
  });
  test("HWM carries across quarters with no fee (Q2, Q3 2024 measured against Q1's NAV)", () => {
    const r = performanceFee(sample("monthly-2y"), terms({ crystallisation: "quarterly" }));
    expect(r.periods[1].highWaterMark).toBe(r.periods[0].endNav);
    expect(r.periods[2].highWaterMark).toBe(r.periods[0].endNav);
  });
  test("monthly crystallisation locks in a fee at a peak that annual never charges", () => {
    // 100 -> 110 (Jan) -> 100 (Feb). Monthly: Jan fee 20% x 10 = 2, NAV 108, HWM 108;
    // Feb NAV 108 x 100/110 = 98.18, no fee. Annual: ends at 100 = HWM, no fee.
    const p = path(["2024-12-31", "100"], ["2025-01-31", "110"], ["2025-02-28", "100"]);
    const m = performanceFee(p, terms({ crystallisation: "monthly" }));
    expect(fees(m)).toEqual(["2.00", "0.00"]);
    expect(m.periods[1].navBeforeFee).toBe("98.18");
    expect(performanceFee(p, terms({ crystallisation: "annual" })).totalFee).toBe("0.00");
  });
  test("accruals: one per observation; the last one equals the crystallised fee; a fall reverses accrual", () => {
    const r = performanceFee(sample("monthly-2y"), terms({ crystallisation: "annual" }));
    const y1 = r.periods[0];
    expect(y1.accruals).toHaveLength(12);
    expect(y1.accruals.at(-1)!.accruedFee).toBe(y1.fee);
    const jun = y1.accruals.find((a) => a.date === "2024-06-30")!;
    expect(jun.accruedFee).toBe("0.00"); // below the HWM after the May-June drawdown
    expect(Number(y1.accruals[3].accruedFee)).toBeGreaterThan(0); // April was above it
  });
  test("every response carries the equalisation note", () => {
    expect(performanceFee(sample("hurdle-year"), terms({})).notes).toEqual([EQUALISATION_NOTE]);
  });
});

describe("terms validation", () => {
  test("rate, crystallisation, hurdle and catch-up rules", () => {
    expect(() => parsePerformanceTerms({})).toThrow(/rate must be a number/);
    expect(() => terms({ crystallisation: "weekly" })).toThrow(/crystallisation must be one of/);
    expect(() => terms({ hurdle: { type: "medium", rate: "0.08" } })).toThrow(/hurdle must be/);
    expect(() => terms({ catchUp: "1" })).toThrow(/catchUp needs a soft hurdle/);
    expect(() => terms({ hurdle: { type: "hard", rate: "0.08" }, catchUp: "1" })).toThrow(/catchUp needs a soft hurdle/);
    expect(() => terms({ hurdle: { type: "soft", rate: "0.08" }, catchUp: "0.2" })).toThrow(/catchUp must be above rate/);
    expect(() => terms({ highWaterMark: "0" })).toThrow(/highWaterMark must be greater than 0/);
  });
});
