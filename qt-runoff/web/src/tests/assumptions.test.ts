// data/assumptions.json and its validation (lib/server/data.ts).
import { describe, expect, test } from "vitest";
import { readAssumptions, validateAssumptions } from "$lib/server/data";

const good = {
  treasuryCap: { perMonth: 0, label: "x", basis: "y", overrides: { "2027-01": 5e9 }, presets: [{ label: "$5B", perMonth: 5e9 }] },
  reinvestment: { billsShare: 0.25, basis: "z" },
};

describe("assumptions", () => {
  test("the shipped file: $0 cap (runoff concluded), labelled; 25% bills share, marked illustrative", () => {
    const a = readAssumptions();
    expect(a.treasuryCap.perMonth).toBe(0);
    expect(a.treasuryCap.basis).toMatch(/1 December 2025/);
    expect(a.treasuryCap.presets.map((p) => p.perMonth)).toEqual([0, 5e9, 25e9, 30e9, 60e9]);
    expect(a.reinvestment.billsShare).toBe(0.25);
    expect(a.reinvestment.basis).toMatch(/ILLUSTRATIVE/);
  });

  test("a valid object passes through", () => {
    expect(validateAssumptions(good).treasuryCap.overrides).toEqual({ "2027-01": 5e9 });
  });

  test("bad values are rejected, naming the field", () => {
    expect(() => validateAssumptions({ ...good, treasuryCap: { ...good.treasuryCap, perMonth: -1 } })).toThrow(/perMonth/);
    expect(() => validateAssumptions({ ...good, treasuryCap: { ...good.treasuryCap, overrides: { Jan: 1 } } })).toThrow(/YYYY-MM/);
    expect(() => validateAssumptions({ ...good, reinvestment: { billsShare: 2 } })).toThrow(/billsShare/);
    expect(() => validateAssumptions({ ...good, treasuryCap: { ...good.treasuryCap, presets: [{ label: 1 }] } })).toThrow(/presets/);
  });
});
