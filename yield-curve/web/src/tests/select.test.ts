import { describe, expect, test } from "vitest";
import { isPlaceholder, originalTerm, pricedOn, selectBenchmarks } from "$lib/curve/select";
import { byCusip, curveDate, securities } from "./fixtures";

const NOV25 = "2026-11-25";
const NOV18 = "2026-11-18";
const cusips = (date: string) =>
  selectBenchmarks(pricedOn(securities, curveDate(date).quotes, date), date).map(
    (s) => `${s.label} ${s.security.cusip}`
  );

describe("placeholders and usable prices", () => {
  test("100 within 14 days of issue is FedInvest's new-listing placeholder", () => {
    const bill = byCusip("912797XJ1"); // 17-week bill issued 24 Nov 2026
    expect(isPlaceholder(bill, 100, NOV25)).toBe(true);
    expect(isPlaceholder(bill, 98.7, NOV25)).toBe(false);
    expect(isPlaceholder(byCusip("91282CRX1"), 100, "2026-12-15")).toBe(false);
  });

  test("pricedOn drops matured securities, placeholders and repeats", () => {
    const quotes = curveDate(NOV25).quotes;
    const priced = pricedOn(securities, quotes, NOV25);
    expect(new Set(quotes.map((q) => q.uuid)).size).toBe(403); // 11 securities are listed twice
    expect(priced.length).toBe(400);
    expect(priced.every((p) => p.security.maturityDate > NOV25)).toBe(true);
    expect(priced.some((p) => p.security.cusip === "912797XJ1")).toBe(false);
    expect(priced.some((p) => p.security.cusip === "912797UL9")).toBe(false); // matured 22 Oct
  });

  test("original term from issue to maturity", () => {
    expect(originalTerm(byCusip("91282CRX1"))).toBeCloseTo(10, 1);
    expect(originalTerm(byCusip("912810UX4"))).toBeCloseTo(20, 0);
  });
});

describe("selectBenchmarks", () => {
  test("25 Nov 2026: six bills and the newest 2–30-year issues", () => {
    expect(cusips(NOV25)).toEqual([
      "1M 912797TC1",
      "2M 912797WR4",
      "3M 912797XA0",
      "4M 912797WL7",
      "6M 912797UX3",
      "1Y 912797WT0",
      "2Y 91282CRU7",
      "3Y 91282CRW3",
      "5Y 91282CRT0",
      "7Y 91282CRV5",
      "10Y 91282CRX1",
      "20Y 912810UX4",
      "30Y 912810UY2",
    ]);
  });

  test("18 Nov 2026: the new 3Y, 10Y and 30Y still show the placeholder, so the previous issues stand in", () => {
    const sel = cusips(NOV18);
    expect(sel).toContain("3Y 91282CRQ6");
    expect(sel).toContain("10Y 91282CRF0");
    expect(sel).toContain("30Y 912810UW6");
    expect(sel).toHaveLength(13);
  });

  test("no bill is used twice", () => {
    const sel = selectBenchmarks(pricedOn(securities, curveDate(NOV25).quotes, NOV25), NOV25);
    expect(new Set(sel.map((s) => s.security.uuid)).size).toBe(sel.length);
  });
});
