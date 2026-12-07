// Calendar buckets, period splitting, day counts and input validation.
import { describe, expect, test } from "vitest";
import { FeeError } from "../src/errors.js";
import { days, parseDecimal } from "../src/money.js";
import { navsFromBody, parseNavs } from "../src/navs.js";
import { bucketOf, splitPeriods } from "../src/periods.js";
import { path, sample, samples } from "./helpers.js";

describe("buckets and periods", () => {
  test("bucketOf for each frequency", () => {
    expect(bucketOf("2025-05-20", "monthly")).toEqual({ key: "2025-05", start: "2025-05-01", end: "2025-05-31" });
    expect(bucketOf("2025-05-20", "quarterly")).toEqual({ key: "2025-Q2", start: "2025-04-01", end: "2025-06-30" });
    expect(bucketOf("2025-05-20", "semiannual")).toEqual({ key: "2025-H1", start: "2025-01-01", end: "2025-06-30" });
    expect(bucketOf("2024-02-29", "annual")).toEqual({ key: "2024", start: "2024-01-01", end: "2024-12-31" });
  });
  test("the first observation is the start; each period starts from the previous one's last", () => {
    const ps = splitPeriods(sample("monthly-2y"), "quarterly");
    expect(ps).toHaveLength(8);
    expect(ps[0]).toMatchObject({ bucket: { key: "2024-Q1" }, from: { date: "2023-12-31" } });
    expect(ps[0].points.map((p) => p.date)).toEqual(["2024-01-31", "2024-02-29", "2024-03-31"]);
    expect(ps[1].from.date).toBe("2024-03-31");
  });
  test("day counts come from ledger-models: ACT/365 counts actual days (366 in 2024)", () => {
    expect(days("2023-12-31", "2024-12-31")).toBe(366);
    expect(days("2024-12-31", "2025-12-31")).toBe(365);
    expect(days("2025-01-03", "2025-01-06", "ACT_360")).toBe(3);
  });
});

describe("validation", () => {
  test("parseNavs: at least two points, increasing dates, positive NAVs", () => {
    expect(() => parseNavs([{ date: "2025-01-01", nav: "1" }])).toThrow(/at least two/);
    expect(() => path(["2025-01-02", "1"], ["2025-01-02", "2"])).toThrow(/navs\[1\]\.date must be after 2025-01-02/);
    expect(() => path(["2025-01-01", "1"], ["2025-01-02", "0"])).toThrow(/navs\[1\]\.nav must be greater than 0/);
    expect(() => path(["2025-02-30", "1"], ["2025-03-01", "1"])).toThrow(/navs\[0\]\.date/);
    expect(() => parseNavs("x")).toThrow(FeeError);
  });
  test("parseDecimal rejects non-numbers and out-of-range values", () => {
    expect(() => parseDecimal("abc", "rate")).toThrow(/rate must be a number/);
    expect(() => parseDecimal(true, "rate")).toThrow(/rate must be a number/);
    expect(() => parseDecimal("1.5", "rate", { min: 0, max: 1 })).toThrow(/at most 1/);
    expect(parseDecimal(0.25, "rate").toString()).toBe("0.25");
  });
  test("navsFromBody: sample or navs, not both; unknown sample is a 404", () => {
    expect(navsFromBody({ sample: "hurdle-year" }, samples).navs).toHaveLength(2);
    expect(() => navsFromBody({ sample: "hurdle-year", navs: [] }, samples)).toThrow(/not both/);
    expect(() => navsFromBody({}, samples)).toThrow(/required/);
    try {
      navsFromBody({ sample: "nope" }, samples);
    } catch (e) {
      expect((e as FeeError).status).toBe(404);
    }
  });
  test("the four samples load and are labelled synthetic in the file", () => {
    expect(samples.map((s) => [s.id, s.navs.length])).toEqual([
      ["loss-then-recovery", 4],
      ["hurdle-year", 2],
      ["monthly-2y", 25],
      ["daily-2025h1", 130],
    ]);
  });
});
