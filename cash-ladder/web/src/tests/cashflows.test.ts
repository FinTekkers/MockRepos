// The ladder's pure functions (lib/ladder/cashflows.ts), on hand-built
// holdings whose cash flows are worked out by hand in each test.
import { describe, expect, test } from "vitest";
import {
  addMonths,
  couponSchedule,
  daysBetween,
  flowsInMonth,
  isMonthEnd,
  largestMonths,
  monthlyLadder,
  monthsFrom,
  projectHolding,
  projectPortfolio,
  totals,
  windowOf,
  type CashFlow,
  type Holding,
} from "$lib/ladder/cashflows";

const AS_OF = "2026-12-02";
const UNTIL = "2036-11-30";

const holding = (h: Partial<Holding>): Holding => ({
  securityId: "id",
  cusip: "TEST",
  productType: "TREASURY_NOTE",
  maturity: "2028-11-15",
  face: 1_000_000,
  inflationCompensation: 0,
  terms: { couponRate: 4, couponFrequency: 2, datedDate: "2025-11-15" },
  ...h,
});

describe("dates", () => {
  test("addMonths keeps the day, clamps to short months, crosses years", () => {
    expect(addMonths("2026-08-15", 6)).toBe("2027-02-15");
    expect(addMonths("2027-08-31", -6)).toBe("2027-02-28");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2027-01-15", -13)).toBe("2025-12-15");
  });

  test("addMonths with eom lands on month ends, leap years included", () => {
    expect(addMonths("2028-08-31", -6, true)).toBe("2028-02-29");
    expect(addMonths("2027-04-30", -6, true)).toBe("2026-10-31");
    expect(isMonthEnd("2028-02-29")).toBe(true);
    expect(isMonthEnd("2027-02-28")).toBe(true);
    expect(isMonthEnd("2028-02-28")).toBe(false);
  });

  test("daysBetween and monthsFrom", () => {
    expect(daysBetween("2026-11-15", "2027-05-15")).toBe(181);
    expect(daysBetween("2028-02-15", "2028-08-15")).toBe(182);
    expect(monthsFrom(AS_OF, 3)).toEqual(["2026-12", "2027-01", "2027-02"]);
  });

  test("windowOf: 120 months from the as-of month, ending on its last day", () => {
    const w = windowOf(AS_OF);
    expect(w.months).toHaveLength(120);
    expect(w.months[0]).toBe("2026-12");
    expect(w.months[119]).toBe("2036-11");
    expect(w.until).toBe(UNTIL);
  });
});

describe("couponSchedule", () => {
  test("semiannual from a mid-month maturity: dates after the as-of only", () => {
    expect(couponSchedule("2028-11-15", 2, AS_OF).map((c) => c.date)).toEqual([
      "2027-05-15",
      "2027-11-15",
      "2028-05-15",
      "2028-11-15",
    ]);
  });

  test("end-of-month maturity: every coupon on a month end (Treasury rule)", () => {
    expect(couponSchedule("2028-02-29", 2, AS_OF).map((c) => c.date)).toEqual([
      "2027-02-28",
      "2027-08-31",
      "2028-02-29",
    ]);
    expect(couponSchedule("2027-04-30", 2, AS_OF).map((c) => c.date)).toEqual(["2027-04-30"]);
  });

  test("each coupon carries the start of its period", () => {
    const [first] = couponSchedule("2027-06-30", 2, AS_OF);
    expect(first).toEqual({ date: "2026-12-31", periodStart: "2026-06-30" });
  });

  test("a coupon on the as-of date itself is not in the future", () => {
    expect(couponSchedule("2027-06-02", 2, "2026-12-02").map((c) => c.date)).toEqual(["2027-06-02"]);
  });

  test("an unsupported frequency throws", () => {
    expect(() => couponSchedule("2028-11-15", 5, AS_OF)).toThrow(/frequency 5/);
  });
});

describe("projectHolding", () => {
  test("a bill: its face on the maturity date, nothing else", () => {
    const { flows, excluded } = projectHolding(
      holding({ productType: "TBILL", maturity: "2027-01-14", terms: { couponRate: 0, couponFrequency: 0, datedDate: "" } }),
      AS_OF,
      UNTIL
    );
    expect(excluded).toBeUndefined();
    expect(flows).toEqual([
      { date: "2027-01-14", month: "2027-01", cusip: "TEST", productType: "TBILL", kind: "PRINCIPAL", amount: 1_000_000 },
    ]);
  });

  test("a 4% note: 20,000 a half-year and the face at maturity", () => {
    const { flows } = projectHolding(holding({}), AS_OF, UNTIL);
    expect(flows.map((f) => [f.date, f.kind, f.amount])).toEqual([
      ["2027-05-15", "COUPON", 20_000],
      ["2027-11-15", "COUPON", 20_000],
      ["2028-05-15", "COUPON", 20_000],
      ["2028-11-15", "COUPON", 20_000],
      ["2028-11-15", "PRINCIPAL", 1_000_000],
    ]);
  });

  test("a bond past the window: coupons up to the window's end, no principal", () => {
    const { flows } = projectHolding(holding({ productType: "TREASURY_BOND", maturity: "2045-02-15" }), AS_OF, UNTIL);
    expect(flows.every((f) => f.kind === "COUPON")).toBe(true);
    expect(flows[0].date).toBe("2027-02-15");
    expect(flows[flows.length - 1].date).toBe("2036-08-15");
    expect(flows).toHaveLength(20);
  });

  test("TIPS: coupons and principal on today's indexed principal, held flat", () => {
    const { flows } = projectHolding(
      holding({ productType: "TIPS", maturity: "2028-01-15", inflationCompensation: 250_000, terms: { couponRate: 2, couponFrequency: 2, datedDate: "2018-01-15" } }),
      AS_OF,
      UNTIL
    );
    // 1,250,000 × 2% / 2 = 12,500.
    expect(flows.map((f) => [f.date, f.kind, f.amount])).toEqual([
      ["2027-01-15", "COUPON", 12_500],
      ["2027-07-15", "COUPON", 12_500],
      ["2028-01-15", "COUPON", 12_500],
      ["2028-01-15", "PRINCIPAL", 1_250_000],
    ]);
  });

  test("TIPS with negative inflation compensation: principal floored at face", () => {
    const { flows } = projectHolding(
      holding({ productType: "TIPS", maturity: "2027-07-15", inflationCompensation: -10_000, terms: { couponRate: 1, couponFrequency: 2, datedDate: "2022-07-15" } }),
      AS_OF,
      UNTIL
    );
    expect(flows.find((f) => f.kind === "PRINCIPAL")!.amount).toBe(1_000_000);
    expect(flows.find((f) => f.kind === "COUPON")!.amount).toBeCloseTo(4_950, 6);
  });

  test("an FRN: principal included, interest excluded and listed", () => {
    const { flows, excluded } = projectHolding(
      holding({ productType: "TREASURY_FRN", maturity: "2027-01-31", terms: { couponRate: 0.098, couponFrequency: 4, datedDate: "2025-01-31" } }),
      AS_OF,
      UNTIL
    );
    expect(flows.map((f) => [f.kind, f.amount])).toEqual([["PRINCIPAL", 1_000_000]]);
    expect(excluded).toMatchObject({ principalIncluded: true, reason: expect.stringMatching(/floating/) });
  });

  test("a first period starting before the dated date is prorated by actual days", () => {
    // Dated 2027-01-02; first coupon 2027-05-15; regular period 2026-11-15 → 2027-05-15 (181 days).
    const { flows } = projectHolding(holding({ terms: { couponRate: 4, couponFrequency: 2, datedDate: "2027-01-02" } }), AS_OF, UNTIL);
    expect(flows[0].date).toBe("2027-05-15");
    expect(flows[0].amount).toBeCloseTo((20_000 * 133) / 181, 6);
    expect(flows[1].amount).toBe(20_000);
  });

  test("the cash row, a matured position, an unknown type and missing terms are excluded with a reason", () => {
    const cases: [Partial<Holding>, RegExp][] = [
      [{ productType: "CURRENCY", maturity: "" }, /no maturity/],
      [{ maturity: "2026-12-01" }, /matured/],
      [{ productType: "CORP_BOND" }, /CORP_BOND not projected/],
      [{ terms: null }, /no security terms/],
      [{ terms: { couponRate: 4, couponFrequency: 0, datedDate: "" } }, /no coupon frequency/],
    ];
    for (const [h, reason] of cases) {
      const r = projectHolding(holding(h), AS_OF, UNTIL);
      expect(r.flows).toEqual([]);
      expect(r.excluded?.reason).toMatch(reason);
      expect(r.excluded?.principalIncluded).toBe(false);
    }
  });
});

describe("ladder", () => {
  const flow = (date: string, kind: "COUPON" | "PRINCIPAL", amount: number, cusip = "A"): CashFlow => ({
    date,
    month: date.slice(0, 7),
    cusip,
    productType: "TREASURY_NOTE",
    kind,
    amount,
  });
  const months = ["2026-12", "2027-01", "2027-02"];

  test("monthlyLadder: coupons vs principal per month, every month, running total", () => {
    const rows = monthlyLadder(
      [flow("2026-12-15", "COUPON", 10), flow("2026-12-31", "PRINCIPAL", 100), flow("2027-02-15", "COUPON", 5)],
      months
    );
    expect(rows).toEqual([
      { month: "2026-12", coupon: 10, principal: 100, total: 110, cumulative: 110, flows: 2 },
      { month: "2027-01", coupon: 0, principal: 0, total: 0, cumulative: 110, flows: 0 },
      { month: "2027-02", coupon: 5, principal: 0, total: 5, cumulative: 115, flows: 1 },
    ]);
    expect(totals(rows)).toEqual({ coupon: 15, principal: 100, total: 115 });
  });

  test("monthlyLadder rejects a flow outside its months", () => {
    expect(() => monthlyLadder([flow("2027-03-01", "COUPON", 1)], months)).toThrow(/outside/);
  });

  test("largestMonths: by total, earlier month on a tie", () => {
    const rows = monthlyLadder(
      [flow("2026-12-15", "COUPON", 5), flow("2027-01-15", "COUPON", 9), flow("2027-02-15", "COUPON", 5)],
      months
    );
    expect(largestMonths(rows, 2).map((r) => r.month)).toEqual(["2027-01", "2026-12"]);
  });

  test("flowsInMonth: that month only, largest first", () => {
    const flows = [flow("2027-01-15", "COUPON", 3, "B"), flow("2027-01-31", "PRINCIPAL", 50, "C"), flow("2026-12-15", "COUPON", 99)];
    expect(flowsInMonth(flows, "2027-01").map((f) => f.cusip)).toEqual(["C", "B"]);
  });

  test("projectPortfolio: flows sorted by date, exclusions collected", () => {
    const p = projectPortfolio(
      [
        holding({ cusip: "N", maturity: "2027-05-15" }),
        holding({ cusip: "B", productType: "TBILL", maturity: "2027-01-07", terms: null }),
        holding({ cusip: "USD", productType: "CURRENCY", maturity: "" }),
      ],
      AS_OF
    );
    expect(p.flows.map((f) => [f.date, f.cusip, f.kind])).toEqual([
      ["2027-01-07", "B", "PRINCIPAL"],
      ["2027-05-15", "N", "COUPON"],
      ["2027-05-15", "N", "PRINCIPAL"],
    ]);
    expect(p.excluded.map((x) => x.cusip)).toEqual(["USD"]);
    expect(p.window.until).toBe(UNTIL);
  });
});
