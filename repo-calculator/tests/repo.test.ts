// The repo maths against hand-worked numbers. Each expected value was
// worked by hand and re-computed independently with Python's decimal module
// (see README "Verification").
import { describe, expect, test } from "vitest";
import { markToMarket, quote, rateOn, repoInterest, startLeg } from "../src/repo.js";
import { Dec } from "../src/money.js";
import { parseTrade } from "../src/trade.js";
import { TERM, d, sample, trade } from "./helpers.js";

describe("term repo (hand-worked: $25mm UST 4.125% Feb-2036)", () => {
  const q = quote(sample("ust-10y-term-repo").trade);
  test("start leg: accrued 1.064878, dirty 94.221128, MV 23,555,281.93, cash 23,084,176.29", () => {
    expect(q.start).toMatchObject({
      accruedInterest: "1.064878",
      dirtyPrice: "94.221128",
      marketValue: "23555281.93",
      haircut: "0.020000",
      startCash: "23084176.29",
    });
  });
  test("end leg: 14 days ACT/360 at 3.92% = 35,190.54; repurchase 23,119,366.83", () => {
    expect(q.end).toMatchObject({ days: 14, repoInterest: "35190.54", repurchasePrice: "23119366.83", repurchasePricePer100: "92.477467" });
  });
  test("cash flows from our side (we repo out: cash in, then out)", () => {
    expect(q.cashFlows.map((f) => f.amount)).toEqual(["23084176.29", "-23119366.83"]);
    expect(q.manufacturedPayments).toEqual([]);
  });
  test("a reverse repo has the same legs with the signs flipped", () => {
    const r = quote(trade({ direction: "reverse" }));
    expect(r.end.repurchasePrice).toBe(q.end.repurchasePrice);
    expect(r.cashFlows.map((f) => f.amount)).toEqual(["-23084176.29", "23119366.83"]);
  });
  test("zero haircut: cash = market value", () => {
    expect(quote(trade({ haircut: "0" })).start.startCash).toBe("23555281.93");
  });
});

describe("initial margin and coupon passing ($50mm UST 3.5% Dec-2028, 102%)", () => {
  const q = quote(sample("ust-2y-reverse-across-coupon").trade);
  test("cash = MV / 1.02; effective haircut 1 - 1/1.02", () => {
    expect(q.start).toMatchObject({ accruedInterest: "1.491803", marketValue: "49480276.64", startCash: "48510075.14", haircut: "0.019608" });
  });
  test("30 days at 3.95% = 159,679.00", () => {
    expect(q.end).toMatchObject({ days: 30, repoInterest: "159679.00", repurchasePrice: "48669754.14" });
  });
  test("the 15 Dec coupon (875,000) is passed back to the seller; we pay it as the buyer", () => {
    expect(q.manufacturedPayments).toEqual([
      { date: "2026-12-15", amount: "875000.00", paidBy: "buyer (cash lender)", paidTo: "seller (cash borrower)" },
    ]);
    expect(q.cashFlows.map((f) => [f.date, f.amount])).toEqual([
      ["2026-11-18", "-48510075.14"],
      ["2026-12-15", "-875000.00"],
      ["2026-12-18", "48669754.14"],
    ]);
  });
  test("haircut and initial margin agree when h = 1 - 1/m", () => {
    const im = startLeg(trade({ haircut: undefined, initialMargin: "1.25" }));
    const hc = startLeg(trade({ haircut: "0.2" }));
    expect(im.cash.toFixed(2)).toBe(hc.cash.toFixed(2));
  });
});

describe("open repo, re-rated daily (SOFR + 5 bp)", () => {
  const s = sample("ust-bill-open-repo");
  const q = quote(s.trade, s.closeDate);
  test("bill collateral: no accrued, cash = MV x 0.995", () => {
    expect(q.start).toMatchObject({ accruedInterest: "0.000000", marketValue: "99461333.00", startCash: "98964026.34" });
  });
  test("16 daily accruals; weekends and Thanksgiving carry the previous fixing", () => {
    expect(q.daily).toHaveLength(16);
    const rate = (date: string) => q.daily!.find((r) => r.date === date)!.rate;
    expect([rate("2026-11-21"), rate("2026-11-22"), rate("2026-11-26"), rate("2026-11-28")]).toEqual([
      "0.0397",
      "0.0397",
      "0.04",
      "0.0403",
    ]);
  });
  test("interest = sum of cash x rate / 360, rounded once: 176,046.01", () => {
    expect(q.end).toMatchObject({ date: "2026-12-04", days: 16, repoInterest: "176046.01", repurchasePrice: "99140072.35" });
    expect(q.daily!.at(-1)!.accrued).toBe("176046.01");
  });
  test("an open repo at one constant rate equals the term repo", () => {
    const open = parseTrade({ ...TERM, endDate: undefined, repoRate: undefined, rateFixings: [{ date: "2026-11-01", rate: "0.0392" }] });
    expect(quote(open, d("2026-12-02")).end.repoInterest).toBe("35190.54");
  });
  test("closeDate is required for an open repo and refused for a term one", () => {
    expect(() => quote(s.trade)).toThrow(/closeDate/);
    expect(() => quote(trade(), d("2026-12-01"))).toThrow(/term repo/);
    expect(() => quote(s.trade, d("2026-11-18"))).toThrow(/after startDate/);
  });
  test("no fixing on a day is an error", () => {
    expect(() => rateOn({ ...s.trade, rateFixings: [] }, d("2026-11-18"))).toThrow(/no rate fixing/);
  });
});

describe("mark-to-market and margin calls", () => {
  const s = sample("ust-30y-reverse");
  test("25 Nov: price up 2.875 -> excess 578,879.90 returned to the seller", () => {
    const m = markToMarket(s.trade, s.mtm.valuationDate, s.mtm.valuationPrice, s.mtm.minimumTransfer);
    expect(m.collateral).toMatchObject({ accruedInterest: "1.316576", marketValue: "18838315.22", startMarketValue: "18245244.57" });
    expect(m.exposure).toMatchObject({ startCash: "17332982.34", days: 7, repoInterestAccrued: "13481.21", total: "17346463.55" });
    expect(m.requiredCollateral).toBe("18259435.32");
    expect(m.excess).toBe("578879.90");
    expect(m.margin).toMatchObject({ action: "return", amount: "578879.90", us: "we deliver" });
  });
  test("stress: price falls to 87.5 -> margin call of 496,120.10 on the seller; we receive", () => {
    const m = markToMarket(s.trade, d("2026-11-25"), new Dec("87.5"), new Dec(100000));
    expect(m.collateral.marketValue).toBe("17763315.22");
    expect(m.excess).toBe("-496120.10");
    expect(m.margin).toEqual({ action: "call", amount: "496120.10", from: "seller (cash borrower)", to: "buyer (cash lender)", us: "we receive" });
  });
  test("we repo out: a call is ours to meet", () => {
    const m = markToMarket(trade(), d("2026-11-25"), new Dec("90"));
    expect(m.margin).toMatchObject({ action: "call", us: "we deliver" });
  });
  test("a deficit under the minimum transfer amount is no call", () => {
    const b = sample("ust-bill-open-repo");
    const m0 = markToMarket(b.trade, b.mtm.valuationDate, b.mtm.valuationPrice);
    expect(m0.excess).toBe("-1612.00");
    expect(m0.margin).toMatchObject({ action: "call", amount: "1612.00" });
    const m1 = markToMarket(b.trade, b.mtm.valuationDate, b.mtm.valuationPrice, new Dec(5000));
    expect(m1.margin).toMatchObject({ action: "none", amount: "0.00", note: "below the minimum transfer amount" });
  });
  test("on the start date at the start price the trade is exactly margined (to the cent)", () => {
    const t = trade({ haircut: "0" });
    const m = markToMarket(t, t.startDate, t.cleanPrice);
    expect(m.excess).toBe("0.00");
    expect(m.margin).toMatchObject({ action: "none", note: "exactly margined" });
  });
  test("coupons passed by the valuation date are listed", () => {
    const t = sample("ust-2y-reverse-across-coupon").trade;
    expect(markToMarket(t, d("2026-12-16"), new Dec("97.9")).manufacturedPayments.map((p) => p.date)).toEqual(["2026-12-15"]);
    expect(markToMarket(t, d("2026-12-14"), new Dec("97.9")).manufacturedPayments).toEqual([]);
  });
  test("valuation date outside the trade is refused", () => {
    expect(() => markToMarket(trade(), d("2026-11-17"), new Dec(95))).toThrow(/on or after startDate/);
    expect(() => markToMarket(trade(), d("2026-12-03"), new Dec(95))).toThrow(/on or before endDate/);
  });
  test("accrued repo interest is exactly the term interest on the end date", () => {
    const t = trade();
    expect(repoInterest(t, startLeg(t).cash, t.endDate!).interest.toFixed(2)).toBe("35190.54");
  });
});
