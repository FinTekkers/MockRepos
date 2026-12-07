// Payoff quotes: on a payment date, mid-period, prepayment fee tiers, good-through.
import { describe, expect, test } from "vitest";
import { Dec } from "../src/money.js";
import { payoffQuote } from "../src/payoff.js";
import { buildSchedule } from "../src/schedule.js";
import { loan } from "./helpers.js";

const mortgage = loan("mortgage-30y-fixed");
const bridge = loan("bridge-3y-balloon");
const personal = loan("personal-5y");

describe("payoff quote", () => {
  test("on a payment date: that payment counts as made, no accrued interest", () => {
    const q = payoffQuote(mortgage, "2026-11-15");
    const row = buildSchedule(mortgage).rows[9];
    expect(row.date).toBe("2026-11-15");
    expect(q).toMatchObject({
      paymentsMade: 10,
      lastPaymentDate: "2026-11-15",
      nextPaymentDate: "2026-12-15",
      principal: row.balance,
      accruedInterest: "0.00",
      interestDays: 0,
      total: row.balance,
    });
  });

  test("mid-period: balance + 30/360 interest from the last payment", () => {
    const q = payoffQuote(mortgage, "2026-12-07");
    expect(q.principal).toBe("396114.44");
    expect(q.interestDays).toBe(22);
    const expected = new Dec("396114.44").mul("0.0625").mul(22).div(360).toDecimalPlaces(2).toFixed(2);
    expect(q.accruedInterest).toBe(expected);
    expect(q.accruedInterest).toBe("1512.94");
    expect(q.total).toBe("397627.38");
    expect(q.perDiem).toBe("68.7699"); // 396,114.44 x 0.0625 / 360
  });

  test("before the first payment: the full principal, interest from funding (ACT/365)", () => {
    const q = payoffQuote(personal, "2026-03-25");
    expect(q).toMatchObject({ paymentsMade: 0, lastPaymentDate: null, interestFrom: "2026-03-10", principal: "25000.00", interestDays: 15 });
    expect(q.accruedInterest).toBe("92.36"); // 25,000 x 0.0899 x 15 / 365
  });

  test("on the funding date: principal only", () => {
    expect(payoffQuote(personal, "2026-03-10").total).toBe("25000.00");
  });

  test("at maturity everything has been paid", () => {
    const q = payoffQuote(mortgage, "2056-01-15");
    expect(q).toMatchObject({ paymentsMade: 360, principal: "0.00", total: "0.00", nextPaymentDate: null });
  });

  test("good-through: interest accrued to that date, fee unchanged", () => {
    const q = payoffQuote(mortgage, "2026-12-07", "2026-12-14");
    expect(q.goodThrough).toEqual({ date: "2026-12-14", interestDays: 29, accruedInterest: "1994.33", total: "398108.77" });
  });

  test.each([
    ["date missing", undefined, undefined, /date is required/],
    ["bad date", "2026-13-01", undefined, /not a real date/],
    ["not ISO", "12/07/2026", undefined, /YYYY-MM-DD/],
    ["before funding", "2026-01-14", undefined, /before the loan was funded/],
    ["after maturity", "2056-01-16", undefined, /after the loan matured/],
    ["goodThrough before date", "2026-12-07", "2026-12-06", /on or after date/],
    ["goodThrough past next payment", "2026-12-07", "2026-12-15", /before the next payment date \(2026-12-15\)/],
  ])("rejects %s", (_, date, gt, msg) => {
    expect(() => payoffQuote(mortgage, date, gt)).toThrow(msg);
  });
});

describe("prepayment fee tiers (bridge loan: 2% in year 1, 1% in year 2)", () => {
  test("year 1: 2% of the principal prepaid", () => {
    const q = payoffQuote(bridge, "2026-12-07");
    expect(q.prepaymentFee).toEqual({ rate: "0.02", withinMonths: 12, amount: "5000.00" });
    // 22 days ACT/360 on 250,000 at 9.5%
    expect(q.accruedInterest).toBe("1451.39");
    expect(q.total).toBe("256451.39");
  });
  test("the last day of year 1 is still 2%; the anniversary is 1%", () => {
    expect(payoffQuote(bridge, "2027-02-14").prepaymentFee.rate).toBe("0.02");
    expect(payoffQuote(bridge, "2027-02-15").prepaymentFee).toEqual({ rate: "0.01", withinMonths: 24, amount: "2500.00" });
  });
  test("year 3: no fee", () => {
    const q = payoffQuote(bridge, "2028-03-01");
    expect(q.prepaymentFee).toEqual({ rate: "0", withinMonths: null, amount: "0.00" });
  });
  test("loans without tiers never charge a fee", () => {
    expect(payoffQuote(mortgage, "2026-02-01").prepaymentFee.amount).toBe("0.00");
  });
});
