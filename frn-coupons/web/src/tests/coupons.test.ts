// The FRN rules on small hand-made inputs.
import { describe, expect, test } from "vitest";
import {
  auctionFor,
  couponFrom,
  dailyAccruals,
  frnView,
  lockoutStart,
  moneyMarketYield,
  paymentDates,
  periods,
  round9,
} from "$lib/frn/coupons";
import type { Fixing, Frn } from "$lib/frn/types";

const frn: Frn = {
  cusip: "TEST",
  datedDate: "2026-01-31",
  issueDate: "2026-02-02",
  maturityDate: "2027-01-31",
  spread: 0.001,
  faceValue: 1000,
};
// Weekly Monday auctions at 4.00% discount.
const flat: Fixing[] = [];
for (let d = Date.UTC(2026, 0, 26); d <= Date.UTC(2026, 11, 28); d += 7 * 86_400_000) {
  flat.push({ date: new Date(d).toISOString().slice(0, 10), discountRate: 0.04 });
}

describe("moneyMarketYield", () => {
  test("hand: d = 4%, 91 days → 360·0.04 / (360 − 3.64) = 0.040408576", () => {
    expect(moneyMarketYield(0.04)).toBe(0.040408576);
    expect(moneyMarketYield(0.04)).toBe(round9((360 * 0.04) / 356.36));
  });
  test("zero stays zero; MMY is above the discount rate", () => {
    expect(moneyMarketYield(0)).toBe(0);
    expect(moneyMarketYield(0.05)).toBeGreaterThan(0.05);
  });
});

describe("schedule", () => {
  test("quarterly month-end payment dates back from maturity", () => {
    expect(paymentDates(frn)).toEqual(["2026-04-30", "2026-07-31", "2026-10-31", "2027-01-31"]);
    expect(periods(frn)[0]).toEqual({ start: "2026-01-31", end: "2026-04-30" });
    expect(periods(frn)[3]).toEqual({ start: "2026-10-31", end: "2027-01-31" });
  });
  test("lockout starts two business days before payment", () => {
    expect(lockoutStart("2026-04-30")).toBe("2026-04-28"); // Thu payment: Tue 28, Wed 29
    expect(lockoutStart("2027-01-31")).toBe("2027-01-28"); // Sun payment: Thu 28, Fri 29
  });
});

describe("auctionFor", () => {
  test("applies from the day after the auction", () => {
    expect(auctionFor(flat, "2026-02-02")?.date).toBe("2026-01-26"); // auction day itself: previous rate
    expect(auctionFor(flat, "2026-02-03")?.date).toBe("2026-02-02");
    expect(auctionFor(flat, "2026-01-26")).toBeNull();
  });
});

describe("dailyAccruals", () => {
  test("flat 4% discount: every day accrues round9((0.040408576 + 0.001)/360)", () => {
    const p = periods(frn)[0];
    const rows = dailyAccruals(frn, flat, p, "2026-12-31");
    expect(rows).toHaveLength(89);
    const daily = round9((0.040408576 + 0.001) / 360);
    expect(daily).toBe(0.000115024);
    expect(rows.every((r) => r.accrual === daily && !r.projected)).toBe(true);
    const c = couponFrom(p, rows);
    expect(c.perUnit).toBeCloseTo(89 * 0.000115024, 12);
    expect(c.days).toBe(89);
  });

  test("lockout days reuse the index of the day before the lockout", () => {
    const stepped = flat.map((f) => (f.date >= "2026-04-27" ? { ...f, discountRate: 0.05 } : f));
    const rows = dailyAccruals(frn, stepped, periods(frn)[0], "2026-12-31");
    const byDate = (d: string) => rows.find((r) => r.date === d)!;
    // The 27 Apr auction would apply from 28 Apr, but 28–29 Apr are locked out at 27 Apr's index.
    expect(byDate("2026-04-27").index).toBe(0.040408576);
    expect(byDate("2026-04-28")).toMatchObject({ lockout: true, index: 0.040408576 });
    expect(byDate("2026-04-29")).toMatchObject({ lockout: true, index: 0.040408576 });
    expect(rows.filter((r) => r.lockout)).toHaveLength(2);
  });

  test("index + spread is floored at zero", () => {
    const negative: Frn = { ...frn, spread: -0.05 };
    const rows = dailyAccruals(negative, flat, periods(frn)[0], "2026-12-31");
    expect(rows.every((r) => r.rate === 0 && r.accrual === 0)).toBe(true);
  });

  test("days after knownThrough hold the latest known index flat", () => {
    const rising = flat.map((f) => ({ ...f, discountRate: f.date > "2026-03-01" ? 0.06 : 0.04 }));
    const rows = dailyAccruals(frn, rising, periods(frn)[0], "2026-02-15");
    const late = rows.filter((r) => r.date > "2026-02-15");
    expect(late.every((r) => r.projected && r.index === 0.040408576)).toBe(true);
    expect(rows.filter((r) => !r.projected).every((r) => r.date <= "2026-02-15")).toBe(true);
  });

  test("no auction before the period: an error", () => {
    expect(() => dailyAccruals(frn, flat.slice(5), periods(frn)[0], "2026-12-31")).toThrow(/No 13-week/);
  });
});

describe("frnView", () => {
  test("past newest first, current period, accrued and projected", () => {
    const v = frnView(frn, flat, "2026-11-30");
    expect(v.knownThrough).toBe("2027-01-04");
    expect(v.past.map((p) => p.end)).toEqual(["2026-10-31", "2026-07-31", "2026-04-30"]);
    expect(v.current?.start).toBe("2026-10-31");
    expect(v.current?.rows).toHaveLength(92);
    expect(v.current?.projected).toBe(true); // lockout days in late Jan are past knownThrough
    expect(v.current!.accruedThroughAsOf).toBeCloseTo(31 * 0.000115024, 12);
    expect(v.current!.perUnit).toBeCloseTo(92 * 0.000115024, 12);
  });
  test("past periods with no fixings are skipped, not fatal; after maturity no current", () => {
    const v = frnView(frn, flat.slice(5), "2027-02-15");
    expect(v.skipped.map((p) => p.end)).toEqual(["2026-04-30"]);
    expect(v.current).toBeNull();
    expect(v.past).toHaveLength(3);
  });
});
