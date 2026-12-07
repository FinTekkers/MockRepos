// The starter logic ($lib/margin/margin.ts) against hand-worked numbers.
// Every expected amount was re-computed independently with Python's decimal
// module over the same data/ files (see README "Verification").
import { describe, expect, test } from "vitest";
import { Dec } from "$lib/margin/bond";
import { compareDays, evaluate, haircutFor, marginCall, remainingYears, roundTo, valuePosition } from "$lib/margin/margin";
import type { Agreement, HaircutSchedule, Treasury } from "$lib/margin/types";

const schedule: HaircutSchedule = {
  bill: [{ maxYears: 1, haircut: "0.005" }],
  note: [
    { maxYears: 1, haircut: "0.005" },
    { maxYears: 5, haircut: "0.02" },
    { maxYears: 10, haircut: "0.03" },
  ],
  bond: [
    { maxYears: 10, haircut: "0.03" },
    { maxYears: 30, haircut: "0.07" },
  ],
};
const note = (over: Partial<Treasury> = {}): Treasury => ({
  uuid: "u-note",
  cusip: "91282CKR1",
  kind: "note",
  coupon: 4.5,
  issueDate: "2024-05-15",
  maturityDate: "2027-05-15",
  ...over,
});
const terms = { exposure: "10000000", threshold: "0", minimumTransfer: "250000", rounding: "10000" };

describe("haircut schedule", () => {
  test("first bucket whose maxYears >= remaining maturity", () => {
    expect(haircutFor(schedule, "note", 0.47)).toEqual({ haircut: new Dec("0.005"), bucket: "note 0-1y" });
    expect(haircutFor(schedule, "note", 3)?.bucket).toBe("note 1-5y");
    expect(haircutFor(schedule, "bond", 29.2)?.haircut.toString()).toBe("0.07");
  });
  test("a boundary belongs to the shorter bucket", () => {
    expect(haircutFor(schedule, "note", 1)?.bucket).toBe("note 0-1y");
    expect(haircutFor(schedule, "note", 1.0001)?.bucket).toBe("note 1-5y");
  });
  test("beyond every bucket is ineligible", () => {
    expect(haircutFor(schedule, "note", 10.5)).toBeNull();
    expect(haircutFor(schedule, "bill", 1.2)).toBeNull();
  });
  test("remaining maturity is actual days / 365", () => {
    expect(remainingYears("2026-11-25", "2027-05-15")).toBeCloseTo(171 / 365, 12);
  });
});

describe("valuePosition (hand-worked: $20mm UST 4.5% May-2027 on 25 Nov 2026)", () => {
  const p = valuePosition(note(), "20000000", "100.0625", "2026-11-25", schedule);
  test("accrued 2.25 x 10 / 181 = 0.124309; MV 20,037,361.88", () => {
    expect(p.accrued).toBe("0.124309");
    expect(p.dirty).toBe("100.186809");
    expect(p.marketValue).toBe("20037361.88");
  });
  test("171 days left: note 0-1y, 0.5% haircut -> 19,937,175.07", () => {
    expect([p.bucket, p.haircut, p.value]).toEqual(["note 0-1y", "0.005", "19937175.07"]);
  });
  test("a bill accrues nothing", () => {
    const bill = valuePosition(note({ kind: "bill", coupon: 0, maturityDate: "2027-01-05" }), "15000000", "99.536472", "2026-11-25", schedule);
    expect([bill.accrued, bill.marketValue, bill.value]).toEqual(["0.000000", "14930470.80", "14855818.45"]);
  });
  test("an ineligible security is valued at 0 after haircut", () => {
    const long = valuePosition(note({ maturityDate: "2037-05-15" }), "1000000", "100", "2026-11-25", schedule);
    expect([long.bucket, long.haircut, long.value]).toEqual(["ineligible", "1", "0.00"]);
  });
});

describe("roundTo", () => {
  test("calls round up, returns round down", () => {
    expect(roundTo(new Dec("3003549.96"), new Dec(10000), true).toFixed(2)).toBe("3010000.00");
    expect(roundTo(new Dec("4430369.04"), new Dec(100000), false).toFixed(2)).toBe("4400000.00");
    expect(roundTo(new Dec("3000000"), new Dec(10000), true).toFixed(2)).toBe("3000000.00");
  });
  test("unit 0 leaves the amount alone", () => {
    expect(roundTo(new Dec("123.45"), new Dec(0), true).toFixed(2)).toBe("123.45");
  });
});

describe("marginCall", () => {
  test("deficit at or above the MTA -> call, rounded up", () => {
    expect(marginCall(terms, new Dec("9700000"))).toMatchObject({ required: "10000000.00", excess: "-300000.00", action: "call", amount: "300000.00" });
    expect(marginCall(terms, new Dec("9749999.99"))).toMatchObject({ action: "call", amount: "260000.00" });
  });
  test("excess -> return, rounded down", () => {
    expect(marginCall(terms, new Dec("10305000"))).toMatchObject({ excess: "305000.00", action: "return", amount: "300000.00" });
  });
  test("below the MTA either way -> nothing moves, with a note", () => {
    expect(marginCall(terms, new Dec("9750000.01"))).toMatchObject({ action: "none", amount: "0.00", note: "below the minimum transfer amount" });
    expect(marginCall(terms, new Dec("10249999"))).toMatchObject({ action: "none" });
  });
  test("exactly margined -> none, no note", () => {
    const c = marginCall(terms, new Dec("10000000"));
    expect([c.action, c.note]).toEqual(["none", undefined]);
  });
  test("the threshold comes off the exposure; required is never negative", () => {
    expect(marginCall({ ...terms, threshold: "1000000" }, new Dec("8800000"))).toMatchObject({ required: "9000000.00", action: "none" });
    expect(marginCall({ ...terms, threshold: "20000000" }, new Dec("5000000"))).toMatchObject({ required: "0.00", action: "return", amount: "5000000.00" });
  });
});

describe("evaluate and compareDays", () => {
  const agreement: Agreement = {
    id: "x",
    name: "X",
    threshold: "0",
    minimumTransfer: "100000",
    rounding: "10000",
    exposure: { "2026-11-18": "20000000", "2026-11-25": "20500000" },
    collateral: [
      { cusip: "91282CKR1", face: "20000000" },
      { cusip: "912828ZZZ", face: "1000000" },
    ],
  };
  const byCusip = new Map([["91282CKR1", note()]]);
  const d1 = evaluate(agreement, "2026-11-18", byCusip, new Map([["u-note", "100.03125"]]), schedule);
  const d2 = evaluate(agreement, "2026-11-25", byCusip, new Map([["u-note", "100.0625"]]), schedule);
  test("an unknown or unpriced CUSIP is listed as missing and counts 0", () => {
    expect(d2.missing).toEqual(["912828ZZZ"]);
    expect(d2.positions).toHaveLength(1);
    expect(d2.call).toMatchObject({ collateralValue: "19937175.07", excess: "-562824.93", action: "call", amount: "570000.00" });
    expect(evaluate(agreement, "2026-11-25", byCusip, new Map(), schedule).missing).toEqual(["91282CKR1", "912828ZZZ"]);
  });
  test("no exposure for the date is an error", () => {
    expect(() => evaluate(agreement, "2026-11-20", byCusip, new Map(), schedule)).toThrow(/no exposure for 2026-11-20/);
  });
  test("change: later minus earlier, call signed +", () => {
    const ch = compareDays(d1, d2);
    expect(ch).toMatchObject({ from: "2026-11-18", to: "2026-11-25", exposure: "500000.00" });
    expect(new Dec(ch.collateralValue).toFixed(2)).toBe(new Dec(d2.call.collateralValue).minus(d1.call.collateralValue).toFixed(2));
    expect(new Dec(ch.signedAmount).toFixed(2)).toBe(new Dec(d2.call.amount).minus(d1.call.amount).toFixed(2));
  });
});
