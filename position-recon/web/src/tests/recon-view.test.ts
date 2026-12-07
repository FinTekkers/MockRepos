// The break table's filter, sort and formats ($lib/recon/view.ts).
import { describe, expect, test } from "vitest";
import { reconcile, type PositionRow } from "$lib/recon/reconcile";
import { filterRows, fmt, fmtDiff, fmtMillions, sortRows } from "$lib/recon/view";

const pos = (cusip: string, quantity: string, marketValue: string | null): PositionRow => ({
  identifierType: "CUSIP",
  identifierValue: cusip,
  securityId: null,
  productType: "TBILL",
  maturityDate: null,
  quantity,
  marketValue,
});

const { rows } = reconcile(
  [pos("A", "100", "99"), pos("B", "100", "99"), pos("C", "100", "99"), pos("D", "100", "99")],
  [pos("A", "100", "99"), pos("B", "90", "89.1"), pos("C", "100", "100"), pos("E", "50", "49")],
  { quantity: "0", price: "0.01", marketValueBp: "0.5" }
);
const keys = (rs: { key: string }[]) => rs.map((r) => r.key.replace("CUSIP ", ""));

describe("filterRows", () => {
  test("breaks only by default: matched rows are collapsed", () => {
    expect(keys(filterRows(rows, "BREAKS")).sort()).toEqual(["B", "C", "D", "E"]);
    expect(keys(filterRows(rows, "BREAKS", true)).sort()).toEqual(["A", "B", "C", "D", "E"]);
  });

  test("one category, or everything", () => {
    expect(keys(filterRows(rows, "PRICE_BREAK"))).toEqual(["C"]);
    expect(keys(filterRows(rows, "MATCHED"))).toEqual(["A"]);
    expect(filterRows(rows, "ALL")).toHaveLength(5);
  });
});

describe("sortRows", () => {
  test("by absolute MV difference, largest first; ties by security", () => {
    expect(keys(sortRows(rows, "marketValueDiff", "desc"))).toEqual(["D", "E", "B", "C", "A"]);
    expect(keys(sortRows(rows, "marketValueDiff", "asc"))).toEqual(["A", "C", "B", "E", "D"]);
  });

  test("by category order, security, quantity difference", () => {
    expect(keys(sortRows(rows, "category", "asc"))).toEqual(["D", "E", "B", "C", "A"]);
    expect(keys(sortRows(rows, "security", "desc"))).toEqual(["E", "D", "C", "B", "A"]);
    expect(keys(sortRows(rows, "quantityDiff", "desc"))).toEqual(["D", "E", "B", "A", "C"]);
  });

  test("does not mutate its input", () => {
    const before = keys(rows);
    sortRows(rows, "security", "desc");
    expect(keys(rows)).toEqual(before);
  });
});

describe("formats", () => {
  test("grouped, signed, millions, and a dash for none", () => {
    expect(fmt("17122312800")).toBe("17,122,312,800");
    expect(fmt("-1234.5", 2)).toBe("−1,234.50");
    expect(fmt(null)).toBe("—");
    expect(fmtDiff("25000000")).toBe("+25,000,000");
    expect(fmtDiff("-0.4")).toBe("0");
    expect(fmtDiff("-3")).toBe("−3");
    expect(fmtMillions("17122312800")).toBe("17,122.3");
  });
});
