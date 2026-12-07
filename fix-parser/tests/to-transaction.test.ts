// ExecutionReport fill -> TransactionProto. The proto is decoded
// independently here (generated classes + the decimal codec), not through
// the converter's own summary.
import { describe, expect, test } from "vitest";
import { SOH, buildFix, parseFix } from "../src/fix/parse.js";
import { ConversionError, executionReportToTransaction } from "../src/fix/to-transaction.js";
import {
  IdentifierTypeProto,
  PositionStatusProto,
  PriceTypeProto,
  TransactionProto,
  TransactionTypeProto,
  decodeDecimal,
} from "../shared/ledger.js";
import { sample } from "./helpers.js";

const convert = (text: string) => executionReportToTransaction(parseFix(text));
const fieldsOf = (text: string) =>
  parseFix(text)
    .fields.filter((f) => ![8, 9, 10].includes(f.tag))
    .map((f) => [f.tag, f.value] as [number, string]);
const rebuild = (text: string, edit: (f: [number, string][]) => [number, string][]) => buildFix(edit(fieldsOf(text)));

describe("a partial fill (DEMO, 200 @ 100.04)", () => {
  const msg = sample("execution-report-partial-fill").message;
  const r = convert(msg);

  test("the proto bytes say BUY 200 @ 100.04, traded 7 Dec, settling 8 Dec, EXECUTED", () => {
    const tx = TransactionProto.deserializeBinary(Buffer.from(r.proto, "base64"));
    expect(tx.getTransactionType()).toBe(TransactionTypeProto.BUY);
    expect(decodeDecimal(tx.getQuantity()!)).toEqual({ unscaled: 200n, scale: 0 });
    expect(decodeDecimal(tx.getPrice()!.getPrice()!)).toEqual({ unscaled: 10004n, scale: 2 });
    expect(tx.getPrice()!.getPriceType()).toBe(PriceTypeProto.UNKNOWN_PRICE_TYPE);
    expect([tx.getTradeDate()!.getYear(), tx.getTradeDate()!.getMonth(), tx.getTradeDate()!.getDay()]).toEqual([
      2026, 12, 7,
    ]);
    expect(tx.getSettlementDate()!.getDay()).toBe(8);
    expect(tx.getPositionStatus()).toBe(PositionStatusProto.EXECUTED);
    expect(
      tx
        .getSecurity()!
        .getIdentifiersList()
        .map((i) => [i.getIdentifierType(), i.getIdentifierValue()]),
    ).toEqual([[IdentifierTypeProto.EXCH_TICKER, "DEMO"]]);
    expect(tx.hasPortfolio()).toBe(false);
    expect(tx.hasUuid()).toBe(false);
    expect(tx.hasAsOf()).toBe(false);
  });

  test("the readable summary matches", () => {
    expect(r.transaction).toEqual({
      objectType: "OBJECT_TYPE_TRANSACTION",
      transactionType: "BUY",
      quantity: "200",
      price: { price: "100.04", priceType: "UNKNOWN_PRICE_TYPE" },
      tradeDate: "2026-12-07",
      settlementDate: "2026-12-08",
      security: { identifiers: [{ type: "EXCH_TICKER", value: "DEMO" }] },
      positionStatus: "EXECUTED",
      isCancelled: false,
    });
  });

  test("every tag of the message is either mapped or listed as unmapped, once", () => {
    const all = parseFix(msg)
      .fields.map((f) => f.tag)
      .sort((a, b) => a - b);
    const seen = [...r.mapped.map((m) => m.tag), ...r.unmapped.map((u) => u.tag)].sort((a, b) => a - b);
    expect(seen).toEqual(all);
    expect(r.mapped.map((m) => [m.tag, m.field])).toEqual([
      [54, "transaction_type"],
      [32, "quantity"],
      [150, "position_status"],
      [31, "price.price"],
      [75, "trade_date"],
      [64, "settlement_date"],
      [55, "security.identifiers[0]"],
    ]);
  });

  test("commission, currency, account, venue and order ids are listed with reasons, not invented", () => {
    const reason = (tag: number) => r.unmapped.find((u) => u.tag === tag)?.reason;
    expect(reason(12)).toMatch(/no fee or commission field/);
    expect(reason(15)).toMatch(/no currency field/);
    expect(reason(1)).toMatch(/not a FinTekkers portfolio/);
    expect(reason(30)).toMatch(/venue/);
    expect(reason(17)).toMatch(/no field for order or execution ids/);
    expect(reason(6)).toMatch(/order-level/);
    expect(reason(60)).toMatch(/not derived from it/);
    expect(reason(49)).toMatch(/session-level/);
  });

  test("unset fields are listed: uuid, as_of, portfolio, price_type, the rest of the security", () => {
    const fields = r.notSet.map((n) => n.field);
    expect(fields).toEqual(
      expect.arrayContaining(["uuid", "as_of", "portfolio", "price.price_type", "security (all but identifiers)"]),
    );
    expect(r.notSet.find((n) => n.field === "price.price_type")?.reason).toMatch(/PriceType\(423\) not sent/);
  });

  test("SOH input gives the same transaction", () => {
    expect(convert(msg.replaceAll("|", SOH))).toEqual(r);
  });
});

describe("a bond fill (made-up CUSIP-sourced id, percent of par)", () => {
  const r = convert(sample("execution-report-bond-fill").message);

  test("SELL 1,000,000 @ 99.84375 PERCENTAGE, identified by SecurityID", () => {
    const tx = TransactionProto.deserializeBinary(Buffer.from(r.proto, "base64"));
    expect(decodeDecimal(tx.getPrice()!.getPrice()!)).toEqual({ unscaled: 9984375n, scale: 5 });
    expect(r.transaction).toMatchObject({
      transactionType: "SELL",
      quantity: "1000000",
      price: { price: "99.84375", priceType: "PERCENTAGE" },
      security: { identifiers: [{ type: "CUSIP", value: "SYNTH0001" }] },
    });
    expect(r.unmapped.find((u) => u.tag === 55)?.reason).toMatch(/informational/);
    expect(r.unmapped.find((u) => u.tag === 167)?.reason).toMatch(/security master/);
  });
});

describe("edge cases", () => {
  const base = sample("execution-report-partial-fill").message;

  test("no TradeDate: trade_date is left unset, not taken from TransactTime", () => {
    const r = convert(rebuild(base, (f) => f.filter(([t]) => t !== 75)));
    expect(r.transaction.tradeDate).toBeNull();
    expect(r.notSet.find((n) => n.field === "trade_date")?.reason).toMatch(/not derived from TransactTime/);
  });

  test("a SecurityIDSource with no IdentifierTypeProto (SEDOL) is listed; the Symbol is used instead", () => {
    const r = convert(rebuild(base, (f) => [...f, [48, "SYNSED1"], [22, "2"]]));
    expect(r.transaction.security).toEqual({ identifiers: [{ type: "EXCH_TICKER", value: "DEMO" }] });
    expect(r.unmapped.filter((u) => u.tag === 48 || u.tag === 22).map((u) => u.reason)).toEqual([
      expect.stringMatching(/SEDOL\) has no IdentifierTypeProto/),
      expect.stringMatching(/SEDOL\) has no IdentifierTypeProto/),
    ]);
  });

  test("PriceType 2 (per unit) maps to ABSOLUTE; 9 (yield) is listed as unset", () => {
    expect(convert(rebuild(base, (f) => [...f, [423, "2"]])).transaction.price.priceType).toBe("ABSOLUTE");
    const y = convert(rebuild(base, (f) => [...f, [423, "9"]]));
    expect(y.transaction.price.priceType).toBe("UNKNOWN_PRICE_TYPE");
    expect(y.notSet.find((n) => n.field === "price.price_type")?.reason).toMatch(/9 \(Yield\)/);
  });

  test.each([
    ["an invalid message", sample("bad-checksum").message, /not a valid FIX 4.4 message/],
    ["a NewOrderSingle", sample("new-order-single-limit").message, /only an ExecutionReport \(8\) converts/],
    ["an acknowledgement (ExecType 0)", sample("execution-report-new").message, /not a fill/],
    ["a short sale (Side 5)", sample("execution-report-short-sale").message, /Sell short.*no matching type/],
    ["a zero LastQty", rebuild(base, (f) => f.map(([t, v]) => [t, t === 32 ? "0" : v])), /LastQty\(32\) is 0/],
  ])("refuses %s", (_, text, msg) => {
    expect(() => convert(text)).toThrow(ConversionError);
    expect(() => convert(text)).toThrow(msg);
  });

  test("an invalid message carries its validation result", () => {
    try {
      convert(sample("missing-required-tags").message);
      expect.unreachable();
    } catch (e) {
      expect((e as ConversionError).validation?.errors).toHaveLength(3);
    }
  });
});
