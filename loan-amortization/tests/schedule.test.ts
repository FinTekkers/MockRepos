// Level-payment and interest-only schedules, and extra principal.
import { describe, expect, test } from "vitest";
import { Dec } from "../src/money.js";
import { buildSchedule, levelPayment, scheduleWithExtra } from "../src/schedule.js";
import { loan, sum, terms } from "./helpers.js";

describe("level payment P = L.r / (1 - (1 + r)^-n)", () => {
  test("$400,000 at 6.25% over 30 years is $2,462.87 a month", () => {
    expect(levelPayment(new Dec(400000), new Dec("0.0625").div(12), 360).toFixed(2)).toBe("2462.87");
  });
  test("$300,000 at 5.50% over 15 years is $2,451.25 a month", () => {
    expect(levelPayment(new Dec(300000), new Dec("0.055").div(12), 180).toFixed(2)).toBe("2451.25");
  });
  test("$10,000 at 0% over 4 periods is $2,500", () => {
    expect(levelPayment(new Dec(10000), new Dec(0), 4).toFixed(2)).toBe("2500.00");
  });
});

describe.each(["mortgage-30y-fixed", "mortgage-15y-fixed", "personal-5y"])("%s schedule", (id) => {
  const t = loan(id);
  const s = buildSchedule(t);

  test("has one row per payment and ends at exactly 0.00", () => {
    expect(s.rows).toHaveLength(t.termPeriods);
    expect(s.rows.at(-1)!.balance).toBe("0.00");
    expect(s.rows.slice(0, -1).every((r) => new Dec(r.balance).gt(0))).toBe(true);
  });

  test("principal paid sums to the loan amount; totals add up", () => {
    expect(sum(s.rows.map((r) => r.principal))).toBe(t.principal.toFixed(2));
    expect(s.totals.principal).toBe(t.principal.toFixed(2));
    expect(sum(s.rows.map((r) => r.interest))).toBe(s.totals.interest);
    expect(sum(s.rows.map((r) => r.payment))).toBe(s.totals.payments);
  });

  test("every row: payment = interest + principal, balance falls by principal", () => {
    let balance = t.principal;
    for (const r of s.rows) {
      expect(new Dec(r.interest).plus(r.principal).toFixed(2)).toBe(r.payment);
      balance = balance.minus(r.principal);
      expect(balance.toFixed(2)).toBe(r.balance);
    }
  });

  test("every payment but the last is the level payment; the last absorbs the rounding", () => {
    expect(s.rows.slice(0, -1).every((r) => r.payment === s.payment)).toBe(true);
    const last = s.rows.at(-1)!;
    expect(new Dec(last.payment).minus(s.payment).abs().lt(id === "personal-5y" ? 25 : 1)).toBe(true);
  });
});

describe("mortgage interest", () => {
  const s = buildSchedule(loan("mortgage-30y-fixed"));
  test("first month is $400,000 x 6.25% / 12 = $2,083.33; dates are monthly from the first payment", () => {
    expect(s.rows[0]).toMatchObject({ n: 1, date: "2026-02-15", interest: "2083.33", principal: "379.54", balance: "399620.46" });
    expect(s.rows[1].date).toBe("2026-03-15");
    expect(s.maturityDate).toBe("2056-01-15");
  });
  test("total interest over 30 years", () => {
    expect(s.totals.interest).toBe("486632.23");
  });
  test("payment dates on the 31st clamp to month end without drifting", () => {
    const t = terms({ kind: "mortgage", principal: 1000, annualRate: "0.06", termPeriods: 4, fundingDate: "2026-12-31" });
    expect(buildSchedule(t).rows.map((r) => r.date)).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"]);
  });
});

describe("private loan interest follows the day count", () => {
  test("personal loan, ACT/365: 31 days on $25,000 at 8.99% = $190.88, then 30 days", () => {
    const s = buildSchedule(loan("personal-5y"));
    expect(s.rows[0]).toMatchObject({ date: "2026-04-10", interest: "190.88", principal: "327.96" });
    // 24,672.04 x 0.0899 x 30 / 365 = 182.30
    expect(s.rows[1]).toMatchObject({ date: "2026-05-10", interest: "182.30" });
  });
  test("the same terms on 30/360 charge 30 days every month", () => {
    const t = terms({ principal: 25000, annualRate: "0.0899", termPeriods: 60, fundingDate: "2026-03-10", dayCount: "THIRTY_360_US" });
    const s = buildSchedule(t);
    expect(s.rows[0].interest).toBe("187.29"); // 25,000 x 0.0899 / 12
  });
});

describe("interest-only with a balloon", () => {
  const t = loan("bridge-3y-balloon");
  const s = buildSchedule(t);
  test("quarterly interest only, ACT/360, then principal in full with the last payment", () => {
    expect(s.rows).toHaveLength(12);
    expect(s.rows.slice(0, -1).every((r) => r.principal === "0.00" && r.balance === "250000.00")).toBe(true);
    // Feb 15 -> May 15 2026 is 89 days: 250,000 x 0.095 x 89 / 360
    expect(s.rows[0]).toMatchObject({ date: "2026-05-15", interest: "5871.53", payment: "5871.53" });
    // May 15 -> Aug 15 is 92 days
    expect(s.rows[1].interest).toBe("6069.44");
    expect(s.rows[11]).toMatchObject({ date: "2029-02-15", principal: "250000.00", payment: "256069.44", balance: "0.00" });
  });
  test("nominal payment is principal x rate / 4", () => {
    expect(s.payment).toBe("5937.50");
  });
});

describe("extra principal", () => {
  const t = loan("mortgage-30y-fixed");
  test("$200 a month shortens the term and saves interest", () => {
    const s = scheduleWithExtra(t, { recurring: new Dec(200) });
    expect(s.rows.at(-1)!.balance).toBe("0.00");
    expect(s.rows[0]).toMatchObject({ payment: "2662.87", principal: "379.54", extra: "200.00" });
    expect(s.comparison.scheduledPayments).toBe(360);
    expect(s.comparison.actualPayments).toBeLessThan(300);
    expect(s.comparison.periodsSaved).toBe(360 - s.rows.length);
    expect(new Dec(s.comparison.interestSaved).gt(90000)).toBe(true);
    expect(sum(s.rows.map((r) => new Dec(r.principal).plus(r.extra!).toFixed(2)))).toBe("400000.00");
  });
  test("a one-off lump goes with the payment it names", () => {
    const s = scheduleWithExtra(t, { lump: { amount: new Dec(50000), atPayment: 12 } });
    expect(s.rows[11].extra).toBe("50000.00");
    expect(s.rows[10].extra).toBe("0.00");
    expect(s.comparison.periodsSaved).toBeGreaterThan(0);
  });
  test("extra larger than the balance is capped and ends the loan", () => {
    const s = scheduleWithExtra(t, { lump: { amount: new Dec(1e9), atPayment: 1 } });
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0]).toMatchObject({ principal: "379.54", extra: "399620.46", balance: "0.00" });
  });
  test("on an interest-only loan extra principal lowers the interest and the balloon", () => {
    const s = scheduleWithExtra(loan("bridge-3y-balloon"), { recurring: new Dec(10000) });
    expect(s.rows).toHaveLength(12);
    expect(s.rows[11].principal).toBe("140000.00");
    expect(new Dec(s.comparison.interestSaved).gt(0)).toBe(true);
  });
  test("lumpAt past the last payment is rejected", () => {
    expect(() => scheduleWithExtra(t, { lump: { amount: new Dec(1), atPayment: 361 } })).toThrow(/lumpAt/);
  });
});
