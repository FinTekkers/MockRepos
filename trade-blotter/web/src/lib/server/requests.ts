/**
 * The page's gRPC requests, built with @fintekkers/ledger-models' messages
 * and wrappers. Exported so scripts/record.ts sends exactly these requests
 * to the live services, and so the mock's tests use them too.
 *
 * - securitySearchRequest: Security.Search by one identifier (CUSIP for a
 *   Treasury, EXCH_TICKER for SPY, XLK and "EUR/USD").
 * - latestPriceRequest: Price.Search by SECURITY_ID, limit 1, as of a time:
 *   the latest price at or before it (price-service orders by as_of desc).
 * - portfolioSearchRequest: Portfolio.Search by name (case-insensitive
 *   substring, as ledger-service does).
 * - createTransactionRequest: Transaction.CreateOrUpdate for one trade.
 * - transactionSearchRequest: Transaction.Search for one portfolio.
 * - positionRequest: Position.Search for one portfolio, net quantity by
 *   security.
 */
import {
  CreateTransactionRequestProto,
  FieldProto,
  Identifier,
  IdentifierProto,
  IdentifierTypeProto,
  MeasureProto,
  PositionFilter,
  PositionStatusProto,
  PositionTypeProto,
  PositionViewProto,
  PriceProto,
  PriceTypeProto,
  QueryPortfolioRequestProto,
  QueryPositionRequestProto,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  QueryTransactionRequestProto,
  RequestOperationTypeProto,
  TransactionProto,
  TransactionTypeProto,
  UUID,
  ZonedDateTime,
  stampOwn,
  toDecimalProto,
  toLocalDate,
  type PortfolioProto,
  type SecurityProto,
} from "../../../../shared/ledger";

export type IdentifierType = (typeof IdentifierTypeProto)[keyof typeof IdentifierTypeProto];

/** A whole-second instant as the timestamp the services accept (with time_zone). */
export function timestampAt(ms: number) {
  return ZonedDateTime.from(new Date(Math.floor(ms / 1000) * 1000)).toProto();
}

/** Security.Search: `type` = `value`, as of `asOfMs`. */
export function securitySearchRequest(value: string, type: IdentifierType, asOfMs: number) {
  const filter = new PositionFilter();
  filter.addObjectFilter(
    FieldProto.IDENTIFIER,
    new Identifier(new IdentifierProto().setIdentifierType(type).setIdentifierValue(value.trim()))
  );
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setAsOf(timestampAt(asOfMs));
  request.setSearchSecurityInput(filter.toProto());
  return request;
}

/** The SECURITY_ID filter of a price search. */
export function securityIdFilter(securityId: string) {
  const filter = new PositionFilter();
  // The wrapper's addObjectFilter declares only Identifier, but the runtime
  // accepts a UUID for SECURITY_ID (as in fx-forwards/ and sigma-moves/).
  filter.addObjectFilter(
    FieldProto.SECURITY_ID,
    new UUID(UUID.fromString(securityId)) as unknown as InstanceType<typeof Identifier>
  );
  return filter.toProto();
}

/** Price.Search: the latest price of one security at or before `asOfMs`. */
export function latestPriceRequest(securityId: string, asOfMs: number) {
  const request = new QueryPriceRequestProto();
  stampOwn(request);
  request.setAsOf(timestampAt(asOfMs));
  request.setSearchPriceInput(securityIdFilter(securityId));
  request.setLimit(1);
  return request;
}

/** Portfolio.Search by name. */
export function portfolioSearchRequest(name: string, asOfMs: number) {
  const request = new QueryPortfolioRequestProto();
  stampOwn(request);
  request.setAsOf(timestampAt(asOfMs));
  request.setNameFilter(name);
  return request;
}

export interface TradeInput {
  security: SecurityProto;
  portfolio: PortfolioProto;
  side: "BUY" | "SELL";
  /** Exact decimal strings, as typed. */
  quantity: string;
  price: string;
  tradeDate: string;
  settleDate: string;
}

/**
 * Transaction.CreateOrUpdate for one executed trade. The security and the
 * portfolio go inline (as recorded); the price is an inline ABSOLUTE price
 * (price per unit, or per 100 face for a Treasury) dated at the trade date.
 * No UUID: the service gives one, as ledger-service does.
 */
export function createTransactionRequest(t: TradeInput, nowMs: number) {
  const now = timestampAt(nowMs);
  const price = new PriceProto();
  stampOwn(price);
  price.setPrice(toDecimalProto(t.price));
  price.setPriceType(PriceTypeProto.ABSOLUTE);
  price.setAsOf(timestampAt(Date.parse(`${t.tradeDate}T00:00:00Z`)));
  price.setSecurity(t.security);

  const txn = new TransactionProto();
  stampOwn(txn);
  txn.setAsOf(now);
  txn.setPortfolio(t.portfolio);
  txn.setSecurity(t.security);
  txn.setTransactionType(t.side === "BUY" ? TransactionTypeProto.BUY : TransactionTypeProto.SELL);
  txn.setQuantity(toDecimalProto(t.quantity));
  txn.setPrice(price);
  txn.setTradeDate(toLocalDate(t.tradeDate));
  txn.setSettlementDate(toLocalDate(t.settleDate));
  txn.setPositionStatus(PositionStatusProto.EXECUTED);

  const request = new CreateTransactionRequestProto();
  stampOwn(request);
  request.setCreateTransactionInput(txn);
  return request;
}

/** A filter on one portfolio's name. */
export function portfolioNameFilter(name: string) {
  return new PositionFilter().addEqualsStringFilter(FieldProto.PORTFOLIO_NAME, name).toProto();
}

/** Transaction.Search: every transaction of one portfolio. */
export function transactionSearchRequest(portfolioName: string, asOfMs: number, limit = 1000) {
  const request = new QueryTransactionRequestProto();
  stampOwn(request);
  request.setAsOf(timestampAt(asOfMs));
  request.setSearchTransactionInput(portfolioNameFilter(portfolioName));
  request.setLimit(limit);
  return request;
}

/** The fields the position table reads. */
export const POSITION_FIELDS = [
  FieldProto.SECURITY_ID,
  FieldProto.IDENTIFIER,
  FieldProto.PRODUCT_TYPE,
  FieldProto.PORTFOLIO_NAME,
];

/** Position.Search: one portfolio's net DIRECTED_QUANTITY by security. */
export function positionRequest(portfolioName: string, asOfMs: number) {
  const request = new QueryPositionRequestProto();
  stampOwn(request);
  request.setOperationType(RequestOperationTypeProto.SEARCH);
  request.setPositionType(PositionTypeProto.TRANSACTION);
  request.setPositionView(PositionViewProto.DEFAULT_VIEW);
  request.setFieldsList(POSITION_FIELDS);
  request.setMeasuresList([MeasureProto.DIRECTED_QUANTITY]);
  request.setFilterFields(portfolioNameFilter(portfolioName));
  request.setAsOf(timestampAt(asOfMs));
  return request;
}
