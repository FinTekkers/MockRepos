// The runoff's pure functions (lib/runoff/runoff.ts), on hand-built
// holdings worked out by hand in each test.
import { describe, expect, test } from "vitest";
import {
  bucketOf,
  capsFor,
  monthlyMaturities,
  monthsFrom,
  projectRunoff,
  startingHoldings,
  summary,
  type Holding,
  type MaturityMonth,
} from "$lib/runoff/runoff";

const AS_OF = "2026-12-02";
const B = 1e9;
const h = (cusip: string, productType: string, maturity: string, face: number): Holding => ({
  cusip,
  productType,
  maturity,
  face,
  couponRate: null,
});
const month = (m: string, bills: number, coupons: number): MaturityMonth => ({
  month: m,
  bills,
  coupons,
  total: bills + coupons,
  securities: [],
});

describe("holdings and maturities", () => {
  const holdings = [
    h("BILL1", "TBILL", "2026-12-10", 30 * B),
    h("BILL0", "TBILL", "2026-12-01", 99 * B), // matured before the as-of date
    h("NOTE1", "TREASURY_NOTE", "2026-12-31", 20 * B),
    h("TIPS1", "TIPS", "2027-01-15", 5 * B),
    h("FRN1", "TREASURY_FRN", "2027-01-31", 2 * B),
    h("BOND1", "TREASURY_BOND", "2045-02-15", 100 * B),
    h("USD", "CURRENCY", "", -500 * B),
  ];

  test("bucketOf: bills, coupons (notes, bonds, TIPS, FRNs), else null", () => {
    expect(bucketOf("TBILL")).toBe("bills");
    expect(["TREASURY_NOTE", "TREASURY_BOND", "TIPS", "TREASURY_FRN"].map(bucketOf)).toEqual(Array(4).fill("coupons"));
    expect(bucketOf("CURRENCY")).toBeNull();
  });

  test("monthsFrom: calendar months from the as-of month, across a year end", () => {
    expect(monthsFrom(AS_OF, 3)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(monthsFrom(AS_OF, 24)[23]).toBe("2028-11");
  });

  test("startingHoldings: Treasuries maturing after the as-of date, by bucket", () => {
    expect(startingHoldings(holdings, AS_OF)).toEqual({ bills: 30 * B, coupons: 127 * B });
  });

  test("monthlyMaturities: per month and bucket, every month, securities earliest first", () => {
    const m = monthlyMaturities(holdings, AS_OF, monthsFrom(AS_OF, 3));
    expect(m.map((x) => [x.month, x.bills, x.coupons, x.total])).toEqual([
      ["2026-12", 30 * B, 20 * B, 50 * B],
      ["2027-01", 0, 7 * B, 7 * B],
      ["2027-02", 0, 0, 0],
    ]);
    expect(m[0].securities.map((s) => s.cusip)).toEqual(["BILL1", "NOTE1"]);
    expect(m[1].securities.map((s) => s.cusip)).toEqual(["TIPS1", "FRN1"]);
  });
});

describe("capsFor", () => {
  const months = ["2026-12", "2027-01", "2027-02"];
  test("the monthly cap, with per-month overrides", () => {
    expect(capsFor(months, 25 * B, { "2027-01": 5 * B })).toEqual([25 * B, 5 * B, 25 * B]);
  });
  test("a negative or missing cap throws, naming the month", () => {
    expect(() => capsFor(months, -1)).toThrow(/2026-12/);
    expect(() => capsFor(months, 0, { "2027-02": NaN })).toThrow(/2027-02/);
  });
});

describe("projectRunoff", () => {
  const start = { bills: 100 * B, coupons: 400 * B };

  test("a cap that binds: runoff = cap, coupons first, the rest reinvested 25/75", () => {
    const [r] = projectRunoff(start, [month("2026-12", 30 * B, 20 * B)], [25 * B], 0.25);
    expect(r.runoff).toEqual({ bills: 5 * B, coupons: 20 * B, total: 25 * B });
    expect(r.reinvested.total).toBe(25 * B);
    expect(r.reinvested.bills).toBeCloseTo(6.25 * B, 0);
    expect(r.reinvested.coupons).toBeCloseTo(18.75 * B, 0);
    // bills 100 − 30 + 6.25; coupons 400 − 20 + 18.75.
    expect(r.holdings.bills).toBeCloseTo(76.25 * B, 0);
    expect(r.holdings.coupons).toBeCloseTo(398.75 * B, 0);
    expect(r.holdings.total).toBeCloseTo(475 * B, 0);
  });

  test("coupons alone over the cap: no bills run off", () => {
    const [r] = projectRunoff(start, [month("2026-12", 10 * B, 40 * B)], [25 * B], 0);
    expect(r.runoff).toEqual({ bills: 0, coupons: 25 * B, total: 25 * B });
    expect(r.holdings.bills).toBe(90 * B);
  });

  test("a cap that does not bind: everything maturing runs off, nothing reinvested", () => {
    const [r] = projectRunoff(start, [month("2026-12", 10 * B, 5 * B)], [60 * B], 0.5);
    expect(r.runoff.total).toBe(15 * B);
    expect(r.reinvested.total).toBe(0);
    expect(r.holdings).toEqual({ bills: 90 * B, coupons: 395 * B, total: 485 * B });
  });

  test("a $0 cap: total unchanged, composition moves with the bills share", () => {
    const rows = projectRunoff(start, [month("2026-12", 40 * B, 0), month("2027-01", 0, 20 * B)], [0, 0], 0);
    expect(rows.map((r) => r.holdings.total)).toEqual([500 * B, 500 * B]);
    expect(rows[1].holdings).toEqual({ bills: 60 * B, coupons: 440 * B, total: 500 * B });
  });

  test("an empty month changes nothing; no cap (Infinity) runs everything off", () => {
    const rows = projectRunoff(start, [month("2026-12", 0, 0), month("2027-01", 50 * B, 50 * B)], [25 * B, Infinity], 0.3);
    expect(rows[0].holdings.total).toBe(500 * B);
    expect(rows[1].runoff.total).toBe(100 * B);
    expect(rows[1].holdings.total).toBe(400 * B);
  });

  test("each month: holdings fall by exactly the runoff", () => {
    const ms = [month("2026-12", 30 * B, 20 * B), month("2027-01", 5 * B, 70 * B), month("2027-02", 0, 10 * B)];
    const rows = projectRunoff(start, ms, [25 * B, 25 * B, 25 * B], 0.4);
    let prev = 500 * B;
    for (const r of rows) {
      expect(r.holdings.total).toBeCloseTo(prev - r.runoff.total, 0);
      expect(r.runoff.total).toBe(Math.min(r.maturing.total, r.cap));
      prev = r.holdings.total;
    }
  });

  test("bad inputs throw", () => {
    expect(() => projectRunoff(start, [month("2026-12", 1, 1)], [], 0.25)).toThrow(/one cap per month/);
    expect(() => projectRunoff(start, [month("2026-12", 1, 1)], [0], 1.5)).toThrow(/bills share/);
  });

  test("summary: start, end, sums and the months where the cap was reached", () => {
    const rows = projectRunoff(start, [month("2026-12", 30 * B, 20 * B), month("2027-01", 0, 10 * B)], [25 * B, 25 * B], 0.25);
    expect(summary(start, rows)).toEqual({
      start: 500 * B,
      end: 465 * B,
      maturing: 60 * B,
      runoff: 35 * B,
      reinvested: 25 * B,
      capBinding: 1,
    });
    expect(summary(start, []).end).toBe(500 * B);
  });
});
