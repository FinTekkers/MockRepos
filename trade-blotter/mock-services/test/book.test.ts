// The mock ledger's book arithmetic (book.ts): exact sums, net positions
// per (portfolio, security), and the ledger's SELL check.
import { describe, expect, test } from "vitest";
import { PortfolioProto, UUID, stampOwn } from "../../shared/ledger";
import { addDec, cmpDec, decString, netPositions, sellShortfall } from "../src/book";
import { freshStore, securityOf, trade } from "./fixtures";

const dec = (s: string) => {
  const [i, f = ""] = s.split(".");
  return { unscaled: BigInt(i + f), scale: f.length };
};

describe("decimal sums", () => {
  test("are exact: 0.1 + 0.2 = 0.3, and scales align", () => {
    expect(decString(addDec(dec("0.1"), dec("0.2")))).toBe("0.3");
    expect(decString(addDec(dec("1000000"), dec("0.125")))).toBe("1000000.125");
    expect(cmpDec(dec("2.50"), dec("2.5"))).toBe(0);
    expect(cmpDec(dec("2.49"), dec("2.5"))).toBe(-1);
  });
});

describe("netPositions", () => {
  const store = freshStore();
  const txns = [
    trade(store, "SPY", "BUY", "100", "728"),
    trade(store, "91282CRU7", "BUY", "1000000", "100.03125"),
    trade(store, "SPY", "SELL", "40", "730"),
    trade(store, "SPY", "BUY", "0.5", "729"),
    trade(store, "EUR/USD", "BUY", "250000", "1.12", "2026-12-08", "2026-12-10"),
  ].map((r) => r.getCreateTransactionInput()!);

  test("nets BUY +, SELL − per security, in first-booked order", () => {
    // Hand count: SPY 100 − 40 + 0.5 = 60.5; the note 1,000,000; EUR 250,000.
    expect(netPositions(txns).map((p) => [securityIdent(p.security), decString(p.quantity), p.trades])).toEqual([
      ["SPY", "60.5", 3],
      ["91282CRU7", "1000000", 1],
      ["EUR/USD", "250000", 1],
    ]);
  });

  test("filters by trade date and portfolio", () => {
    expect(netPositions(txns, { tradeDateOnOrBefore: "2026-12-07" }).map((p) => securityIdent(p.security))).toEqual([
      "SPY",
      "91282CRU7",
    ]);
    expect(netPositions(txns, { portfolioName: "Another portfolio" })).toEqual([]);
    expect(netPositions(txns, { portfolioName: store.portfolios[0].getPortfolioName() })).toHaveLength(3);
  });

  test("keeps a position that nets to zero, with quantity 0", () => {
    const flat = [trade(store, "XLK", "BUY", "10", "160"), trade(store, "XLK", "SELL", "10", "161")].map(
      (r) => r.getCreateTransactionInput()!
    );
    expect(netPositions(flat).map((p) => decString(p.quantity))).toEqual(["0"]);
  });

  test("separates portfolios", () => {
    const other = stampOwn(new PortfolioProto())
      .setPortfolioName("Second book")
      .setUuid(new UUID(UUID.fromString("00000000-0000-4000-8000-000000000002")).toUUIDProto());
    const t = trade(store, "SPY", "BUY", "5", "728").getCreateTransactionInput()!.setPortfolio(other);
    const rows = netPositions([...txns, t]).filter((p) => securityIdent(p.security) === "SPY");
    expect(rows.map((r) => [r.portfolioName, decString(r.quantity)])).toEqual([
      [store.portfolios[0].getPortfolioName(), "60.5"],
      ["Second book", "5"],
    ]);
  });
});

describe("sellShortfall (the ledger's pre-write SELL check)", () => {
  const store = freshStore();
  const book = [trade(store, "SPY", "BUY", "100", "728").getCreateTransactionInput()!];

  test("allows a sell up to the held quantity, and any buy", () => {
    expect(sellShortfall(book, trade(store, "SPY", "SELL", "100", "728").getCreateTransactionInput()!)).toBeUndefined();
    expect(sellShortfall([], trade(store, "SPY", "BUY", "1", "728").getCreateTransactionInput()!)).toBeUndefined();
  });

  test("refuses more than is held, with ledger-service's message", () => {
    const msg = sellShortfall(book, trade(store, "SPY", "SELL", "100.5", "728").getCreateTransactionInput()!);
    expect(msg).toMatch(/^A sell transaction was created but there are no tax lots to reduce\./);
    expect(msg).toContain("Trying to close quantity of 100.5 and 100 available.");
    const none = sellShortfall(book, trade(store, "XLK", "SELL", "1", "160").getCreateTransactionInput()!);
    expect(none).toContain(`and 0 available. Portfolio: Test Portfolio 2, Security ${idOfSecurity(store, "XLK")}`);
  });
});

function securityIdent(s: ReturnType<typeof securityOf>) {
  return s.getIdentifiersList()[0].getIdentifierValue();
}
function idOfSecurity(store: ReturnType<typeof freshStore>, identifier: string) {
  return UUID.fromUUIDProto(securityOf(store, identifier).getUuid())!.toString();
}
