/**
 * The page's server load over a real (loopback) mock gRPC server, then the
 * FRN view on the recorded data.
 *
 * Hand check (scripts/check-coupon.py, an independent Python `decimal`
 * implementation of the same rules, run on data/): 91282CNQ0 (spread
 * 0.159%), coupon paid 31 Oct 2026 for 31 Jul → 31 Oct 2026, 92 days.
 *   First day (31 Jul) uses the 27 Jul auction, 3.815%:
 *     index = 360 × 0.03815 / (360 − 0.03815 × 91) = 0.038521481
 *   Lockout: 31 Oct is a Saturday, so Thu 29 and Fri 30 Oct use 28 Oct's
 *   index (26 Oct auction, 4.050% → 0.040918907).
 *   Sum of daily accruals = 0.010479890 → 1.047989 per $100,
 *   USD 10,479.89 per USD 1,000,000.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { createPriceSearch, createSecuritySearch, type Searches } from "$lib/server/closes";
import { FRN_CUSIPS, loadFrns } from "$lib/server/frn";
import { frnView } from "$lib/frn/coupons";
import type { FrnPageData } from "$lib/frn/types";

let stop: () => void;
let data: FrnPageData;

beforeAll(async () => {
  const { server, port } = await startServer("127.0.0.1:0");
  stop = () => server.forceShutdown();
  const addr = `127.0.0.1:${port}`;
  const searches: Searches = { security: createSecuritySearch(addr), price: createPriceSearch(addr) };
  data = await loadFrns(searches);
});
afterAll(() => stop?.());

const cnq0 = () => data.frns.find((f) => f.cusip === "91282CNQ0")!;

describe("loadFrns", () => {
  test("reads the eight FRNs and 105 weekly auctions, with no errors", () => {
    expect(data.errors).toEqual([]);
    expect(data.frns.map((f) => f.cusip)).toEqual([...FRN_CUSIPS]);
    expect(data.fixings).toHaveLength(105);
    expect(data.fixings[0]).toEqual({ date: "2024-12-02", discountRate: expect.any(Number) });
    expect(data.latestFixing).toBe("2026-11-30");
  });

  test("the FRN fields come from the protos (spread percent → decimal)", () => {
    expect(cnq0()).toEqual({
      cusip: "91282CNQ0",
      datedDate: "2025-07-31",
      issueDate: "2025-07-31",
      maturityDate: "2027-07-31",
      spread: 0.00159,
      faceValue: 1000,
    });
    const rs2 = data.frns.find((f) => f.cusip === "91282CRS2")!;
    expect([rs2.datedDate, rs2.issueDate, rs2.spread]).toEqual(["2026-10-31", "2026-11-02", 0.00038]);
  });

  test("a failing service is reported, not thrown", async () => {
    const failing: Searches = {
      security: async () => {
        throw new Error("down");
      },
      price: async () => [],
    };
    const d = await loadFrns(failing);
    expect(d.frns).toEqual([]);
    expect(d.errors).toHaveLength(FRN_CUSIPS.length + 1);
    expect(d.latestFixing).toBeNull();
  });
});

describe("frnView on the recorded data", () => {
  test("91282CNQ0's 31 Oct 2026 coupon matches the hand computation", () => {
    const v = frnView(cnq0(), data.fixings, "2026-11-30");
    const oct = v.past.find((p) => p.end === "2026-10-31")!;
    expect(oct.start).toBe("2026-07-31");
    expect(oct.days).toBe(92);
    expect(oct.perUnit).toBeCloseTo(0.01047989, 12);
    expect(oct.perUnit * 1_000_000).toBeCloseTo(10479.89, 6);
    expect(oct.projected).toBe(false);
  });

  test("91282CNQ0 has paid five coupons by 30 Nov 2026; none skipped", () => {
    const v = frnView(cnq0(), data.fixings, "2026-11-30");
    expect(v.past.map((p) => p.end)).toEqual([
      "2026-10-31",
      "2026-07-31",
      "2026-04-30",
      "2026-01-31",
      "2025-10-31",
    ]);
    expect(v.skipped).toEqual([]);
  });

  test("current period: known through 7 Dec, then the 30 Nov index held flat", () => {
    const v = frnView(cnq0(), data.fixings, "2026-11-30");
    const c = v.current!;
    expect([c.start, c.end, c.rows.length]).toEqual(["2026-10-31", "2027-01-31", 92]);
    expect(v.knownThrough).toBe("2026-12-07");
    const first = c.rows[0];
    expect(first.auction.date).toBe("2026-10-26");
    const projected = c.rows.filter((r) => r.projected);
    expect(projected[0].date).toBe("2026-12-08");
    expect(projected.every((r) => r.auction.date === "2026-11-30")).toBe(true);
    expect(c.rows.filter((r) => r.lockout).map((r) => r.date)).toEqual(["2027-01-28", "2027-01-29", "2027-01-30"]);
    expect(c.perUnit).toBeGreaterThan(c.accruedThroughAsOf);
  });

  test("every outstanding FRN has a current period and projected coupon", () => {
    for (const f of data.frns) {
      const v = frnView(f, data.fixings, "2026-11-30");
      expect(v.current, f.cusip).not.toBeNull();
      expect(v.skipped, f.cusip).toEqual([]);
      expect(v.current!.perUnit, f.cusip).toBeGreaterThan(0.009);
    }
  });
});
