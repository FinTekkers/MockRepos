import { describe, expect, test } from "vitest";
import { dateLabel, formatLocal, formatPct, formatUsd, formatUsdPerUnit } from "$lib/reval/format";

describe("format", () => {
  test("formatUsd rounds, groups and signs", () => {
    expect(formatUsd(1234567.6)).toBe("1,234,568");
    expect(formatUsd(-1500.2, true)).toBe("−1,500");
    expect(formatUsd(42, true)).toBe("+42");
    expect(formatUsd(0.4, true)).toBe("0");
  });
  test("local amounts, percents, rates and dates", () => {
    expect(formatLocal(20000000, "JPY")).toBe("20,000,000");
    expect(formatLocal(98.5, "EUR")).toBe("98.50");
    expect(formatPct(-3.575)).toBe("-3.58%");
    expect(formatPct(1)).toBe("+1.00%");
    expect(formatUsdPerUnit(1 / 158.34)).toBe("0.0063155");
    expect(formatUsdPerUnit(1.1193)).toBe("1.11930");
    expect(dateLabel("2026-10-09")).toBe("9 Oct 2026");
    expect(dateLabel(null)).toBe("—");
  });
});
