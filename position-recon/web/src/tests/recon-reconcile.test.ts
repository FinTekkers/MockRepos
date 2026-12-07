// The reconciliation ($lib/recon/reconcile.ts): each category, the
// tolerance edges, the summary.
import { describe, expect, test } from "vitest";
import {
  impliedPrice,
  reconcile,
  type PositionRow,
  type Tolerance,
} from "$lib/recon/reconcile";

const TOL: Tolerance = { quantity: "0", price: "0.01", marketValueBp: "0.5" };

function pos(cusip: string, quantity: string, marketValue: string | null, extra: Partial<PositionRow> = {}): PositionRow {
  return {
    identifierType: "CUSIP",
    identifierValue: cusip,
    securityId: null,
    productType: "TBILL",
    maturityDate: "2027-01-07",
    quantity,
    marketValue,
    ...extra,
  };
}

const one = (t: PositionRow[], c: PositionRow[], tol = TOL) => {
  const { rows } = reconcile(t, c, tol);
  expect(rows).toHaveLength(1);
  return rows[0];
};

describe("categories", () => {
  test("MATCHED: same quantity and market value", () => {
    const r = one([pos("A", "1000000", "990000.00")], [pos("A", "1000000", "990000")]);
    expect(r.category).toBe("MATCHED");
    expect(r.hasDiff).toBe(false);
    expect(r.quantityDiff).toBe("0");
    expect(r.marketValueDiff).toBe("0");
  });

  test("MISSING_AT_CUSTODIAN and MISSING_AT_TRADER, with the missing side's MV as the diff", () => {
    const { rows } = reconcile([pos("A", "100", "99")], [pos("B", "200", "198")], TOL);
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(byKey["CUSIP A"]).toMatchObject({
      category: "MISSING_AT_CUSTODIAN",
      custodian: null,
      quantityDiff: "-100",
      marketValueDiff: "-99",
    });
    expect(byKey["CUSIP B"]).toMatchObject({
      category: "MISSING_AT_TRADER",
      trader: null,
      quantityDiff: "200",
      marketValueDiff: "198",
    });
  });

  test("QUANTITY_BREAK: any quantity difference with an exact tolerance, and it wins over price", () => {
    const r = one([pos("A", "1000000", "990000")], [pos("A", "999999", "500000")]);
    expect(r.category).toBe("QUANTITY_BREAK");
    expect(r.quantityDiff).toBe("-1");
  });

  test("PRICE_BREAK: quantities agree, price beyond tolerance", () => {
    // 99.00 vs 99.02: price diff 0.02 > 0.01.
    const r = one([pos("A", "100000000", "99000000")], [pos("A", "100000000", "99020000")]);
    expect(r.category).toBe("PRICE_BREAK");
    expect(r.priceDiff).toBe("0.02");
    expect(r.reason).toBe("Price beyond tolerance");
  });

  test("PRICE_BREAK: market value on one side only", () => {
    const r = one([pos("A", "100", null)], [pos("A", "100", "99")]);
    expect(r.category).toBe("PRICE_BREAK");
    expect(r.reason).toMatch(/custodian side only/);
  });

  test("no market value on either side (an FRN with no fixing): compared on quantity alone", () => {
    const r = one([pos("A", "100", null)], [pos("A", "100", null)]);
    expect(r).toMatchObject({ category: "MATCHED", hasDiff: false, marketValueDiff: null, priceDiff: null });
  });

  test("the custodian's ISIN for the trader's CUSIP is one security", () => {
    const r = one(
      [pos("912828Z78", "100", "99")],
      [pos("", "100", "99", { identifierType: "ISIN", identifierValue: "US912828Z781" })]
    );
    expect(r.category).toBe("MATCHED");
    expect(r.custodian?.keySource).toBe("ISIN");
  });

  test("two positions with the same key on one side are summed", () => {
    const r = one(
      [pos("A", "60", "59.4"), pos("A", "40", "39.6")],
      [pos("A", "100", "99")]
    );
    expect(r.category).toBe("MATCHED");
    expect(r.trader?.quantity).toBe("100");
  });
});

describe("tolerance edges", () => {
  // 1,000,000 face at 99.00: MV 990,000; 0.5 bp of MV = 49.50.
  const T = [pos("A", "1000000", "990000")];

  test("MV diff exactly at 0.5 bp is MATCHED with a diff; one cent more is a PRICE_BREAK", () => {
    const at = one(T, [pos("A", "1000000", "990049.50")]);
    expect(at).toMatchObject({ category: "MATCHED", hasDiff: true, reason: "Within tolerance" });
    const over = one(T, [pos("A", "1000000", "990049.51")]);
    expect(over).toMatchObject({ category: "PRICE_BREAK", reason: "Market value beyond tolerance" });
  });

  test("price diff exactly at 0.01 is within; above it breaks (with a loose MV tolerance)", () => {
    const loose = { ...TOL, marketValueBp: "100" };
    expect(one(T, [pos("A", "1000000", "990100")], loose).category).toBe("MATCHED");
    expect(one(T, [pos("A", "1000000", "990100.01")], loose).category).toBe("PRICE_BREAK");
  });

  test("a quantity tolerance lets small quantity differences match", () => {
    const tol = { ...TOL, quantity: "5", marketValueBp: "100", price: "1" };
    expect(one(T, [pos("A", "1000005", "990000")], tol)).toMatchObject({ category: "MATCHED", hasDiff: true });
    expect(one(T, [pos("A", "1000006", "990000")], tol).category).toBe("QUANTITY_BREAK");
  });
});

describe("summary", () => {
  test("counts per category and the total absolute MV difference", () => {
    const { summary } = reconcile(
      [pos("A", "100", "99"), pos("B", "100", "99"), pos("C", "100", "99"), pos("D", "100", "99")],
      [pos("A", "100", "99"), pos("B", "90", "89.1"), pos("C", "100", "100"), pos("E", "50", "49")],
      TOL
    );
    expect(summary.counts).toEqual({
      MISSING_AT_CUSTODIAN: 1,
      MISSING_AT_TRADER: 1,
      QUANTITY_BREAK: 1,
      PRICE_BREAK: 1,
      MATCHED: 1,
    });
    // |−9.9| + |+1| + |−99| + |+49|
    expect(summary.totalAbsMarketValueDiff).toBe("158.9");
    expect(summary.traderPositions).toBe(4);
    expect(summary.custodianPositions).toBe(4);
  });

  test("implied price is MV ÷ quantity × 100, none without MV or quantity", () => {
    expect(impliedPrice("1000000", "990000")).toBe("99");
    expect(impliedPrice("0", "1")).toBeNull();
    expect(impliedPrice("100", null)).toBeNull();
  });
});
