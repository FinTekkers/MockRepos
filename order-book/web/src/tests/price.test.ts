import { describe, expect, test } from "vitest";
import { formatPrice, parsePrice } from "$lib/engine/price";

describe("ticks <-> dollars", () => {
  test("formats ticks as dollars and cents", () => {
    expect(formatPrice(10005)).toBe("100.05");
    expect(formatPrice(10000)).toBe("100.00");
    expect(formatPrice(7)).toBe("0.07");
    expect(formatPrice(10009.5)).toBe("100.095");
    expect(formatPrice(-3)).toBe("-0.03");
  });

  test("parses up to two decimals", () => {
    expect(parsePrice("100.05")).toBe(10005);
    expect(parsePrice("100.5")).toBe(10050);
    expect(parsePrice(" 99 ")).toBe(9900);
    expect(parsePrice("0.01")).toBe(1);
  });

  test("rejects blanks, signs, exponents, zero and a third decimal", () => {
    for (const t of ["", "abc", "100.055", "-1", "1e3", "0", "0.00", "100,05"])
      expect(parsePrice(t), t).toBeNull();
  });

  test("round-trips every cent from 0.01 to 2.00", () => {
    for (let t = 1; t <= 200; t++) expect(parsePrice(formatPrice(t))).toBe(t);
  });
});
