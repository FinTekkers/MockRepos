// Forward pricing (which NAV an order deals at) and swing pricing.
import { describe, expect, test } from "vitest";
import { dealingDate, swingPrice } from "$lib/nav/dealing";
import { Dec } from "$lib/nav/money";
import type { Order } from "$lib/nav/types";

const navDates = ["2026-10-02", "2026-10-05", "2026-10-06"]; // Fri, Mon, Tue
const order = (receivedAt: string): Order => ({ id: "X", investor: "test", type: "subscription", amount: "100", receivedAt });
const swing = { threshold: "0.02", factor: "0.0025" };

describe("dealingDate (forward pricing, 12:00 cut-off)", () => {
  test("before the cut-off on a NAV date: that day's NAV", () => {
    expect(dealingDate(order("2026-10-05T11:59"), navDates, "12:00")).toBe("2026-10-05");
  });
  test("at or after the cut-off: the next NAV date", () => {
    expect(dealingDate(order("2026-10-05T12:00"), navDates, "12:00")).toBe("2026-10-06");
    expect(dealingDate(order("2026-10-02T16:40"), navDates, "12:00")).toBe("2026-10-05");
  });
  test("on a weekend: the next NAV date, whatever the time", () => {
    expect(dealingDate(order("2026-10-03T09:00"), navDates, "12:00")).toBe("2026-10-05");
  });
  test("after the last NAV date: undefined (pending)", () => {
    expect(dealingDate(order("2026-10-06T13:00"), navDates, "12:00")).toBeUndefined();
  });
  test("rejects a malformed receivedAt", () => {
    expect(() => dealingDate(order("2026-10-05 09:00"), navDates, "12:00")).toThrow(/receivedAt/);
  });
});

describe("swingPrice", () => {
  const nps = new Dec("100.0000");
  const nav = new Dec("50000000");
  test("net inflow over the threshold swings up by the factor", () => {
    const s = swingPrice(nps, new Dec("1200000"), nav, swing);
    expect(s).toMatchObject({ swung: "up" });
    expect(s.price.toFixed(4)).toBe("100.2500");
    expect(s.netFlowRatio.toString()).toBe("0.024");
  });
  test("net outflow over the threshold swings down", () => {
    const s = swingPrice(nps, new Dec("-1150000"), nav, swing);
    expect(s.swung).toBe("down");
    expect(s.price.toFixed(4)).toBe("99.7500");
  });
  test("exactly at the threshold, or below it, does not swing", () => {
    expect(swingPrice(nps, new Dec("1000000"), nav, swing).swung).toBeNull();
    expect(swingPrice(nps, new Dec("-999999"), nav, swing).price.toFixed(4)).toBe("100.0000");
  });
  test("with swing off the price is the NAV per share", () => {
    expect(swingPrice(nps, new Dec("5000000"), nav, null)).toMatchObject({ swung: null });
  });
  test("rounds the swung price to 4 dp half-up", () => {
    // 99.7034 x 1.0025 = 99.95265850 -> 99.9527
    expect(swingPrice(new Dec("99.7034"), new Dec("1200000"), new Dec("50098271.85"), swing).price.toFixed(4)).toBe("99.9527");
  });
});
