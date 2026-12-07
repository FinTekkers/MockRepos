// The mock's RPCs in-process (no socket): searches over the recorded data,
// Transaction.CreateOrUpdate's ledger-style validation, and Transaction /
// Position.Search over the in-memory book. One test runs the page's calls
// end to end over a loopback server on port 0.
import { status } from "@grpc/grpc-js";
import { describe, expect, test } from "vitest";
import {
  FieldProto,
  IdentifierTypeProto,
  LocalTimestampProto,
  MeasureProto,
  Position,
  PositionFilter,
  PositionFilterOperator,
  PositionStatusProto,
  PositionTypeProto,
  PriceTypeProto,
  TransactionTypeProto,
  decimalString,
} from "../../shared/ledger";
import {
  latestPriceRequest,
  portfolioSearchRequest,
  positionRequest,
  securitySearchRequest,
  transactionSearchRequest,
} from "../../web/src/lib/server/requests";
import {
  createTransaction as createRpc,
  searchPositions,
  searchSecurities,
} from "../../web/src/lib/server/grpc";
import { startServer } from "../src/server";
import {
  MockError,
  createTransaction,
  portfolioSearch,
  positionSearch,
  priceSearch,
  securitySearch,
  transactionSearch,
} from "../src/services";
import { NOW, freshStore, idOf, securityOf, trade } from "./fixtures";

const SPY = "3c167669-bcad-538a-bc6d-b7e65e5b215e";
const PORTFOLIO = "Test Portfolio 2";

function rejects(fn: () => unknown, code: status, text: RegExp | string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(MockError);
    expect(grpcName((e as MockError).code)).toBe(grpcName(code));
    expect((e as Error).message).toMatch(text);
    return;
  }
  throw new Error("expected a MockError");
}
const grpcName = (c: number) => status[c];

describe("Security.Search", () => {
  const store = freshStore();
  test("finds by CUSIP, by exchange ticker and by SECURITY_ID", () => {
    const byCusip = securitySearch(store, securitySearchRequest("91282CRX1", IdentifierTypeProto.CUSIP, NOW));
    expect(byCusip[0].getSecurityResponseList().map((s) => s.getBondDetails()?.getMaturityDate()?.getYear())).toEqual([2036]);
    const fx = securitySearch(store, securitySearchRequest("EUR/USD", IdentifierTypeProto.EXCH_TICKER, NOW));
    expect(idOf(fx[0].getSecurityResponseList()[0].getUuid())).toBe("ba10bc1f-ff83-5327-b5fe-fc9095f9571c");
    const req = securitySearchRequest("SPY", IdentifierTypeProto.EXCH_TICKER, NOW);
    expect(securitySearch(store, req)[0].getQuerySecurityInput()).toBe(req);
  });

  test("an identifier of the wrong type or unknown value finds nothing", () => {
    expect(securitySearch(store, securitySearchRequest("SPY", IdentifierTypeProto.CUSIP, NOW))[0].getSecurityResponseList()).toEqual([]);
    expect(securitySearch(store, securitySearchRequest("QQQ", IdentifierTypeProto.EXCH_TICKER, NOW))[0].getSecurityResponseList()).toEqual([]);
  });

  test("rejects an as_of without a time zone, and an unsupported filter", () => {
    const req = securitySearchRequest("SPY", IdentifierTypeProto.EXCH_TICKER, NOW);
    req.setAsOf(new LocalTimestampProto().setTimestamp(req.getAsOf()!.getTimestamp()));
    rejects(() => securitySearch(store, req), status.INVALID_ARGUMENT, /time_zone/);
    const bad = securitySearchRequest("SPY", IdentifierTypeProto.EXCH_TICKER, NOW);
    bad.getSearchSecurityInput()!.getFiltersList()[0].setField(FieldProto.ASSET_CLASS);
    rejects(() => securitySearch(store, bad), status.INVALID_ARGUMENT, /does not filter on ASSET_CLASS/);
  });
});

describe("Price.Search and Portfolio.Search", () => {
  const store = freshStore();
  test("the latest recorded price at or before as_of; nothing before it", () => {
    const [r] = priceSearch(store, latestPriceRequest(SPY, NOW));
    expect(r.getPriceResponseList().map((p) => decimalString(p.getPrice()))).toEqual(["728.080017"]);
    expect(r.getErrorsOrWarnings()).toBeUndefined();
    const early = priceSearch(store, latestPriceRequest(SPY, Date.parse("2026-12-03T00:00:00Z")));
    expect(early[0].getPriceResponseList()).toEqual([]);
  });

  test("an unset limit gets the live default-limit warning", () => {
    const req = latestPriceRequest(SPY, NOW).setLimit(0);
    const [r] = priceSearch(store, req);
    expect(r.getErrorsOrWarnings()!.getWarningsList()[0].getDetail()!.getMessageForUser()).toBe("Results limited to 1000 records");
  });

  test("Portfolio.Search: case-insensitive substring of the name", () => {
    const names = (s: string) =>
      portfolioSearch(store, portfolioSearchRequest(s, NOW))[0].getPortfolioResponseList().map((p) => p.getPortfolioName());
    expect(names("test portfolio")).toEqual([PORTFOLIO]);
    expect(names("SOMA")).toEqual([]);
    rejects(() => portfolioSearch(store, portfolioSearchRequest("", NOW)), status.INVALID_ARGUMENT, /name_filter/);
  });
});

describe("Transaction.CreateOrUpdate", () => {
  test("books a valid trade, giving it a UUID, and echoes the request", () => {
    const store = freshStore();
    const req = trade(store, "SPY", "BUY", "100", "728.08");
    const res = createTransaction(store, req, () => "11111111-1111-4111-8111-111111111111");
    expect(idOf(res.getTransactionResponse()!.getUuid())).toBe("11111111-1111-4111-8111-111111111111");
    expect(res.getCreateTransactionRequest()).toBe(req);
    expect(store.transactions).toHaveLength(1);
  });

  test("missing type, status, price and quantity: INVALID_ARGUMENT with the ledger's messages, nothing booked", () => {
    const store = freshStore();
    const req = trade(store, "SPY", "BUY", "100", "728");
    const t = req.getCreateTransactionInput()!;
    t.setTransactionType(TransactionTypeProto.UNKNOWN).setPositionStatus(PositionStatusProto.UNKNOWN);
    t.clearPrice();
    t.clearQuantity();
    rejects(
      () => createTransaction(store, req),
      status.INVALID_ARGUMENT,
      /^There was an error with the requests\. Please call the validate endpoint to see granular errors: The transaction needs a type .*; The transaction needs a position status .*; price is required for transaction creation; quantity is missing or not a valid decimal$/
    );
    expect(store.transactions).toEqual([]);
  });

  test("an inline price with no price type breaks ledger-models' rule", () => {
    const store = freshStore();
    const req = trade(store, "SPY", "BUY", "100", "728");
    req.getCreateTransactionInput()!.getPrice()!.setPriceType(PriceTypeProto.UNKNOWN_PRICE_TYPE);
    rejects(() => createTransaction(store, req), status.INVALID_ARGUMENT, /price\.price_type: price_type is UNKNOWN_PRICE_TYPE/);
  });

  test("no transaction, or no portfolio: INVALID_ARGUMENT", () => {
    const store = freshStore();
    const empty = trade(store, "SPY", "BUY", "1", "728");
    empty.clearCreateTransactionInput();
    rejects(() => createTransaction(store, empty), status.INVALID_ARGUMENT, "There was no transaction provided in the request");
    const noPortfolio = trade(store, "SPY", "BUY", "1", "728");
    noPortfolio.getCreateTransactionInput()!.clearPortfolio();
    rejects(() => createTransaction(store, noPortfolio), status.INVALID_ARGUMENT, /missing a required field \(portfolio\)/);
  });

  test("a sell beyond the position: FAILED_PRECONDITION, nothing booked", () => {
    const store = freshStore();
    createTransaction(store, trade(store, "XLK", "BUY", "50", "160.81"));
    rejects(
      () => createTransaction(store, trade(store, "XLK", "SELL", "60", "161")),
      status.FAILED_PRECONDITION,
      /Trying to close quantity of 60 and 50 available/
    );
    expect(store.transactions).toHaveLength(1);
    createTransaction(store, trade(store, "XLK", "SELL", "50", "161"));
    expect(store.transactions).toHaveLength(2);
  });
});

describe("Transaction.Search and Position.Search over the book", () => {
  const store = freshStore();
  createTransaction(store, trade(store, "91282CRU7", "BUY", "2000000", "100.03125"));
  createTransaction(store, trade(store, "SPY", "BUY", "100", "728"));
  createTransaction(store, trade(store, "91282CRU7", "SELL", "500000", "100.1"));
  createTransaction(store, trade(store, "EUR/USD", "BUY", "1000000", "1.12", "2026-12-08", "2026-12-10"));

  test("Transaction.Search: the portfolio's trades in booking order; another name finds none", () => {
    const [r] = transactionSearch(store, transactionSearchRequest(PORTFOLIO, NOW));
    expect(r.getTransactionResponseList().map((t) => decimalString(t.getQuantity()))).toEqual(["2000000", "100", "500000", "1000000"]);
    expect(transactionSearch(store, transactionSearchRequest("Nobody", NOW))[0].getTransactionResponseList()).toEqual([]);
    expect(transactionSearch(store, transactionSearchRequest(PORTFOLIO, NOW, 2))[0].getTransactionResponseList()).toHaveLength(2);
  });

  test("Position.Search: net DIRECTED_QUANTITY per security, readable with the Position wrapper", () => {
    const [r] = positionSearch(store, positionRequest(PORTFOLIO, NOW));
    const rows = r.getPositionsList().map((p) => {
      const w = new Position(p);
      return [
        (w.getFieldValue(FieldProto.IDENTIFIER) as { getIdentifierValue(): string }).getIdentifierValue(),
        String(w.getFieldValue(FieldProto.PRODUCT_TYPE)),
        String(w.getFieldValue(FieldProto.PORTFOLIO_NAME)),
        decimalString(p.getMeasuresList()[0].getMeasureDecimalValue()),
      ];
    });
    // Hand count: the note 2,000,000 − 500,000 = 1,500,000.
    expect(rows).toEqual([
      ["91282CRU7", "TREASURY_NOTE", PORTFOLIO, "1500000"],
      ["SPY", "ETF", PORTFOLIO, "100"],
      ["EUR/USD", "FX_SPOT", PORTFOLIO, "1000000"],
    ]);
    expect(String(new Position(r.getPositionsList()[1]).getFieldValue(FieldProto.SECURITY_ID))).toBe(SPY);
  });

  test("Position.Search: a TRADE_DATE ≤ filter leaves out later trades", () => {
    const req = positionRequest(PORTFOLIO, NOW);
    const f = req.getFilterFields()!;
    // The wrapper packs a Date as a LocalDateProto of its local calendar day.
    const extra = new PositionFilter()
      .addFilter(FieldProto.TRADE_DATE, PositionFilterOperator.LESS_THAN_OR_EQUALS, new Date(2026, 11, 7))
      .toProto()
      .getFiltersList();
    f.setFiltersList([...f.getFiltersList(), ...extra]);
    const [r] = positionSearch(store, req);
    expect(r.getPositionsList()).toHaveLength(2);
  });

  test("Position.Search rejects what it does not compute", () => {
    rejects(
      () => positionSearch(store, positionRequest(PORTFOLIO, NOW).setMeasuresList([MeasureProto.MARKET_VALUE])),
      status.INVALID_ARGUMENT,
      /DIRECTED_QUANTITY only, not MARKET_VALUE/
    );
    rejects(
      () => positionSearch(store, positionRequest(PORTFOLIO, NOW).setPositionType(PositionTypeProto.TAX_LOT)),
      status.UNIMPLEMENTED,
      /no tax lots/
    );
    rejects(
      () => positionSearch(store, positionRequest(PORTFOLIO, NOW).setFieldsList([FieldProto.MATURITY_DATE])),
      status.INVALID_ARGUMENT,
      /does not return field MATURITY_DATE/
    );
  });
});

describe("over a loopback server", () => {
  test("search, book, then Position.Search; errors carry the gRPC status", async () => {
    const { server, port, store } = await startServer("127.0.0.1:0", freshStore());
    const addr = `127.0.0.1:${port}`;
    try {
      const found = await searchSecurities(securitySearchRequest("SPY", IdentifierTypeProto.EXCH_TICKER, NOW), addr);
      expect(found[0].getSecurityResponseList()).toHaveLength(1);
      await createRpc(trade(store, "SPY", "BUY", "10", "728"), addr);
      const err = await createRpc(trade(store, "SPY", "SELL", "11", "728"), addr).catch((e) => e);
      expect(err.code).toBe(status.FAILED_PRECONDITION);
      const positions = (await searchPositions(positionRequest(PORTFOLIO, NOW), addr)).flatMap((r) => r.getPositionsList());
      expect(positions.map((p) => decimalString(p.getMeasuresList()[0].getMeasureDecimalValue()))).toEqual(["10"]);
      expect(securityOf(store, "SPY")).toBeDefined();
    } finally {
      server.forceShutdown();
    }
  });
});
