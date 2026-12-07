// The blotter's core functions (trade.ts): settle-date defaults by product,
// validation, notional and the position table. Expected numbers are worked
// by hand in the comments.
import { describe, expect, test } from "vitest";
import {
  defaultSettleDate,
  notional,
  parseAmount,
  positionRows,
  totalMarketValue,
  validateTrade,
  type TradeForm,
  type UniverseSecurity,
} from "$lib/blotter/trade";

// Last prices as recorded (data/prices.jsonl).
const NOTE: UniverseSecurity = {
  securityId: "id-note",
  identifier: "91282CRU7",
  productType: "TREASURY_NOTE",
  label: "UST 4.625% 2028-10-31",
  lastPrice: "100.03125",
  lastPriceDate: "2026-11-25",
};
const SPY: UniverseSecurity = {
  securityId: "id-spy",
  identifier: "SPY",
  productType: "ETF",
  label: "SPDR S&P 500 ETF Trust",
  lastPrice: "728.080017",
  lastPriceDate: "2026-12-04",
};
const EUR: UniverseSecurity = {
  securityId: "id-eur",
  identifier: "EUR/USD",
  productType: "FX_SPOT",
  label: "EUR/USD FX Spot Rate",
  lastPrice: "1.1193",
  lastPriceDate: "2026-10-09",
};
const UNIVERSE = [NOTE, SPY, EUR];

const form = (over: Partial<TradeForm> = {}): TradeForm => ({
  identifier: "SPY",
  side: "BUY",
  quantity: "100",
  price: "728.08",
  tradeDate: "2026-12-04",
  settleDate: "",
  ...over,
});

describe("defaultSettleDate", () => {
  test("Treasuries T+1, equities T+1, FX T+2, on US business days", () => {
    // Wed 25 Nov: Thanksgiving on the 26th, so T+1 is Fri 27th, T+2 Mon 30th.
    expect(defaultSettleDate("2026-11-25", "TREASURY_NOTE")).toBe("2026-11-27");
    expect(defaultSettleDate("2026-11-25", "ETF")).toBe("2026-11-27");
    expect(defaultSettleDate("2026-11-25", "FX_SPOT")).toBe("2026-11-30");
    // Fri 4 Dec → Mon 7 Dec; FX → Tue 8 Dec.
    expect(defaultSettleDate("2026-12-04", "TREASURY_BOND")).toBe("2026-12-07");
    expect(defaultSettleDate("2026-12-04", "FX_SPOT")).toBe("2026-12-08");
  });

  test("no default for an unknown product or a bad date", () => {
    expect(defaultSettleDate("2026-12-04", "INTEREST_RATE_SWAP")).toBeNull();
    expect(defaultSettleDate("not a date", "ETF")).toBeNull();
  });
});

describe("validateTrade", () => {
  test("a good trade passes, the settle date defaulted and amounts cleaned", () => {
    const v = validateTrade(form({ quantity: "1,000" }), SPY);
    expect(v).toEqual({
      ok: true,
      trade: {
        security: SPY,
        side: "BUY",
        quantity: "1000",
        price: "728.08",
        tradeDate: "2026-12-04",
        settleDate: "2026-12-07",
        settleDefaulted: true,
      },
    });
  });

  test("every required field is reported at once", () => {
    const v = validateTrade({ identifier: "", side: "", quantity: "", price: "", tradeDate: "", settleDate: "" }, undefined);
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(Object.keys(v.errors).sort()).toEqual(["identifier", "price", "quantity", "side", "tradeDate"]);
      expect(v.errors.quantity).toBe("Quantity is required.");
    }
  });

  test("an unknown security is named", () => {
    const v = validateTrade(form({ identifier: "QQQ" }), undefined);
    expect(!v.ok && v.errors.identifier).toBe('No security found for "QQQ".');
  });

  test("quantity must be a positive number", () => {
    for (const [q, msg] of [
      ["0", "Quantity must be positive."],
      ["-5", "Quantity must be positive."],
      ["ten", "Quantity must be a number."],
    ]) {
      const v = validateTrade(form({ quantity: q }), SPY);
      expect(!v.ok && v.errors.quantity, q).toBe(msg);
    }
  });

  test("price within ±10% of the last price passes, inclusive; beyond fails with the range", () => {
    // SPY last 728.080017: bounds 655.2720153 and 800.8880187.
    expect(validateTrade(form({ price: "800.88" }), SPY).ok).toBe(true);
    expect(validateTrade(form({ price: "655.28" }), SPY).ok).toBe(true);
    const hi = validateTrade(form({ price: "800.89" }), SPY);
    expect(!hi.ok && hi.errors.price).toBe(
      "Price 800.89 is 10.0% from the last price 728.080017 (2026-12-04); allowed 655.272015 to 800.888019."
    );
    expect(validateTrade(form({ price: "655.27" }), SPY).ok).toBe(false);
    // The note: last 100.03125, so 110.0343 is the upper bound; 110.04 fails.
    expect(validateTrade(form({ identifier: "91282CRU7", price: "110.03" }), NOTE).ok).toBe(true);
    expect(validateTrade(form({ identifier: "91282CRU7", price: "110.04" }), NOTE).ok).toBe(false);
  });

  test("a security with no recorded price cannot pass the price check", () => {
    const v = validateTrade(form(), { ...SPY, lastPrice: null, lastPriceDate: null });
    expect(!v.ok && v.errors.price).toBe("No recorded price for SPY to check against.");
  });

  test("settle date: not before the trade date, a business day, a real date", () => {
    const before = validateTrade(form({ settleDate: "2026-12-03" }), SPY);
    expect(!before.ok && before.errors.settleDate).toBe("Settle date 2026-12-03 is before the trade date 2026-12-04.");
    const holiday = validateTrade(form({ tradeDate: "2026-11-25", settleDate: "2026-11-26" }), SPY);
    expect(!holiday.ok && holiday.errors.settleDate).toBe("Settle date 2026-11-26 is not a US business day.");
    const bad = validateTrade(form({ settleDate: "2026-13-01" }), SPY);
    expect(!bad.ok && bad.errors.settleDate).toBe("Settle date must be a date (YYYY-MM-DD).");
    // Same-day settlement is allowed, and a typed date is kept.
    const same = validateTrade(form({ settleDate: "2026-12-04" }), SPY);
    expect(same.ok && [same.trade.settleDate, same.trade.settleDefaulted]).toEqual(["2026-12-04", false]);
  });

  test("FX defaults to T+2", () => {
    const v = validateTrade(form({ identifier: "EUR/USD", quantity: "1000000", price: "1.12", tradeDate: "2026-12-24" }), EUR);
    expect(v.ok && v.trade.settleDate).toBe("2026-12-29");
  });

  test("parseAmount strips separators and rejects text", () => {
    expect(parseAmount("1,000,000.50")).toBe("1000000.50");
    expect(parseAmount(" 2 500 ")).toBe("2500");
    expect(parseAmount("1e6")).toBeNull();
  });
});

describe("notional and positions", () => {
  test("notional: Treasuries per 100 face, ETFs and FX per unit", () => {
    // 1,000,000 face × 100.03125 / 100 = 1,000,312.50
    expect(notional(1_000_000, 100.03125, "TREASURY_NOTE")).toBeCloseTo(1_000_312.5, 6);
    // 100 × 728.080017 = 72,808.0017
    expect(notional(100, 728.080017, "ETF")).toBeCloseTo(72_808.0017, 6);
    // EUR 1,000,000 × 1.1193 = USD 1,119,300
    expect(notional(1_000_000, 1.1193, "FX_SPOT")).toBeCloseTo(1_119_300, 6);
  });

  test("positionRows joins to the universe, values at the last price, keeps universe order", () => {
    const rows = positionRows(
      [
        { securityId: "id-eur", quantity: "-250000" },
        { securityId: "id-spy", quantity: "60.5" },
        { securityId: "id-note", quantity: "1500000" },
        { securityId: "id-other", quantity: "7" },
      ],
      UNIVERSE
    );
    expect(rows.map((r) => [r.identifier, r.quantity, r.marketValue])).toEqual([
      ["91282CRU7", 1_500_000, 1_500_468.75], // 1.5m × 100.03125 / 100
      ["SPY", 60.5, 60.5 * 728.080017],
      ["EUR/USD", -250_000, -250_000 * 1.1193],
      ["id-other", 7, null],
    ]);
    // Hand total: 1,500,468.75 + 44,048.841 − 279,825 = 1,264,692.591
    expect(totalMarketValue(rows)).toBeCloseTo(1_264_692.591, 3);
  });
});
