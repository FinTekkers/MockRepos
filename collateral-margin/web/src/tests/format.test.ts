import { describe, expect, test } from "vitest";
import { actionLabel, dateLabel, formatCoupon, formatDelta, formatHaircut, formatMoney } from "$lib/margin/format";

describe("format", () => {
  test("money, deficits in parentheses, deltas signed", () => {
    expect(formatMoney("3010000")).toBe("3,010,000.00");
    expect(formatMoney("-176948.12")).toBe("(176,948.12)");
    expect(formatDelta("-900000.00")).toBe("−900,000.00");
    expect(formatDelta("1370000")).toBe("+1,370,000.00");
    expect(formatDelta("0.00")).toBe("0.00");
  });
  test("haircut, date, coupon, action", () => {
    expect(formatHaircut("0.005")).toBe("0.5%");
    expect(dateLabel("2026-11-25")).toBe("25 Nov 2026");
    expect([formatCoupon(4.125), formatCoupon(0), formatCoupon(5)]).toEqual(["4 1/8", "—", "5"]);
    expect([actionLabel("call", "3010000"), actionLabel("none", "0")]).toEqual(["Call 3,010,000.00", "None"]);
  });
});
