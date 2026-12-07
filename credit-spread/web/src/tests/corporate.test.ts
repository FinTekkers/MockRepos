/**
 * The bond maths against valuation-service. corporate-bond/data/load.json
 * (this repo; recorded 3 Dec 2026 from valuation-service, trade 3 Dec,
 * settling 4 Dec 2026) gives, for the CoreWeave notes:
 *   81.375 → accrued 0.0770833…, YIELD_TO_MATURITY 0.16474602165824031…
 *   60     → 0.27902562786127255…;  110 → 0.0603…  (sweep)
 */
import { describe, expect, test } from "vitest";
import { bondAccrued, bondDirtyFromYield, bondSchedule, bondYield, days360 } from "$lib/spread/corporate";
import { CRWV } from "./fixtures";

describe("days360 (30/360 US, bond basis)", () => {
  test("whole months count 30 days; the 31st rules", () => {
    expect(days360("2026-06-01", "2026-12-01")).toBe(180);
    expect(days360("2026-06-01", "2026-11-25")).toBe(174);
    expect(days360("2026-01-31", "2026-03-31")).toBe(60); // both 31sts → 30
    expect(days360("2026-01-15", "2026-03-31")).toBe(76); // end 31st kept when start < 30
    expect(days360("2026-02-28", "2026-03-31")).toBe(33); // no February rule (see corporate.ts)
  });
});

describe("bondSchedule", () => {
  test("1 Jun / 1 Dec coupons back from maturity, 4.625 per 100, principal at the end", () => {
    const s = bondSchedule(CRWV, "2026-12-04");
    expect(s.previous).toBe("2026-12-01");
    expect(s.flows.map((f) => f.date)).toEqual([
      "2027-06-01", "2027-12-01", "2028-06-01", "2028-12-01", "2029-06-01", "2029-12-01", "2030-06-01",
    ]);
    expect(s.flows.slice(0, -1).every((f) => f.amount === 4.625)).toBe(true);
    expect(s.flows.at(-1)!.amount).toBe(104.625);
  });

  test("a coupon date itself is not a remaining flow", () => {
    expect(bondSchedule(CRWV, "2026-12-01").flows[0].date).toBe("2027-06-01");
  });

  test("accrual never starts before the dated date", () => {
    // The real first coupon (1 Dec 2025, a long first period) is not
    // modelled; it only matters for settlement before Dec 2025.
    expect(bondSchedule(CRWV, "2025-05-30").previous).toBe("2025-05-27");
    expect(bondAccrued(CRWV, "2025-05-30")).toBeCloseTo((4.625 * 3) / 180, 12);
  });

  test("at or after maturity it throws", () => {
    expect(() => bondSchedule(CRWV, "2030-06-01")).toThrow(/matures/);
  });
});

describe("bondYield vs valuation-service (corporate-bond/data/load.json)", () => {
  test("81.375 settling 4 Dec 2026: accrued and yield match to 1e-12", () => {
    expect(bondAccrued(CRWV, "2026-12-04")).toBeCloseTo(0.0770833333333333, 12);
    expect(bondYield(CRWV, "2026-12-04", 81.375)).toBeCloseTo(0.16474602165824031, 12);
  });

  test("the sweep's 60 matches too", () => {
    expect(bondYield(CRWV, "2026-12-04", 60)).toBeCloseTo(0.27902562786127255, 11);
  });

  test("price → yield → price round-trips", () => {
    const y = bondYield(CRWV, "2026-11-25", 81.744);
    const dirty = bondDirtyFromYield(CRWV, "2026-11-25", y);
    expect(dirty).toBeCloseTo(81.744 + bondAccrued(CRWV, "2026-11-25"), 10);
  });

  test("at a 9.25% yield on a coupon date the bond is at par", () => {
    expect(bondDirtyFromYield(CRWV, "2026-12-01", 0.0925)).toBeCloseTo(100, 10);
  });
});
