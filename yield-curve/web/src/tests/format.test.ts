import { describe, expect, test } from "vitest";
import { dateLabel, formatBp, formatCoupon, formatPct, formatPrice, niceTicks } from "$lib/curve/format";

describe("format", () => {
  test("percent and basis points", () => {
    expect(formatPct(0.046062)).toBe("4.606%");
    expect(formatPct(undefined)).toBe("—");
    expect(formatBp(-19.04)).toBe("−19.0");
    expect(formatBp(3.25)).toBe("+3.3");
    expect(formatBp(0)).toBe("0.0");
  });

  test("Treasury coupons in eighths", () => {
    expect(formatCoupon(4.625)).toBe("4 5/8");
    expect(formatCoupon(5.125)).toBe("5 1/8");
    expect(formatCoupon(4.75)).toBe("4 3/4");
    expect(formatCoupon(5)).toBe("5");
    expect(formatCoupon(0)).toBe("—");
  });

  test("dates and prices", () => {
    expect(dateLabel("2026-11-25")).toBe("25 Nov 2026");
    expect(formatPrice(101.4375)).toBe("101.4375");
    expect(formatPrice(99.672944)).toBe("99.672944");
  });

  test("niceTicks covers the range with round steps", () => {
    expect(niceTicks(0, 30, 6)).toEqual([0, 5, 10, 15, 20, 25, 30]);
    const t = niceTicks(0.0395, 0.0555, 5);
    expect(t[0]).toBeLessThanOrEqual(0.0395);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(0.0555);
    expect(t.length).toBeLessThanOrEqual(8);
  });
});
