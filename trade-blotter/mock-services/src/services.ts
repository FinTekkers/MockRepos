/**
 * The six RPCs the page calls, as pure functions over the Store: a request
 * message in, the response message(s) out, or a MockError. Messages are the
 * @fintekkers/ledger-models classes. server.ts wires these to grpc-js with
 * the package's service definitions; every other RPC on those services is
 * left out, so grpc-js answers UNIMPLEMENTED. Tests call these functions
 * in-process, with no socket.
 *
 * Reads over the recorded data (data/):
 * - Security.Search: IDENTIFIER (type and value) and SECURITY_ID filters,
 *   EQUALS, ANDed, over the recorded securities.
 * - Price.Search: SECURITY_ID filter; each security's one recorded price
 *   when its as_of is at or before the request's (the live service orders
 *   by as_of desc and applies `limit`, so this is what limit 1 returns).
 *   Unset limit: the live default-limit warning.
 * - Portfolio.Search: name_filter, a case-insensitive substring, as
 *   ledger-service does.
 *
 * The in-memory book (store.transactions):
 * - Transaction.CreateOrUpdate: ledger-service's validateCreateRequest
 *   checks and messages (TransactionAPIGRPCImpl), ledger-models'
 *   transaction rules for the two fields the ledger enforces, then its
 *   pre-write SELL check (FAILED_PRECONDITION). On success the transaction
 *   gets a UUID if it has none and is appended.
 * - Transaction.Search: PORTFOLIO_NAME / PORTFOLIO_ID EQUALS; limit, with
 *   the ledger's default of 1,000 and its warning.
 * - Position.Search: TRANSACTION positions, DEFAULT_VIEW, measure
 *   DIRECTED_QUANTITY, derived from the book (book.ts).
 *
 * Anything else is rejected (INVALID_ARGUMENT or UNIMPLEMENTED), naming
 * what was asked: never a silently ignored filter.
 */
import { randomUUID } from "node:crypto";
import { status } from "@grpc/grpc-js";
import {
  CreateTransactionResponseProto,
  FieldMapEntry,
  FieldProto,
  IdentifierProto,
  LocalDateProto,
  MeasureMapEntry,
  MeasureProto,
  MessageProto,
  PositionFilterOperator,
  PositionProto,
  PositionTypeProto,
  PositionViewProto,
  QueryPortfolioResponseProto,
  QueryPositionResponseProto,
  QueryPriceResponseProto,
  QuerySecurityResponseProto,
  QueryTransactionResponseProto,
  SummaryProto,
  TransactionTypeProto,
  PositionStatusProto,
  UUID,
  UUIDProto,
  WarningProto,
  decodeDecimal,
  enumName,
  instrumentTypeOf,
  isUnsetDecimal,
  isoOfLocalDate,
  pack,
  stampOwn,
  timestampMillis,
  toDecimalProto,
  validateTransactionRules,
  ProductTypeProto,
  type CreateTransactionRequestProto,
  type DecimalValueProto,
  type LocalTimestampProto,
  type PositionFilterProto,
  type QueryPortfolioRequestProto,
  type QueryPositionRequestProto,
  type QueryPriceRequestProto,
  type QuerySecurityRequestProto,
  type QueryTransactionRequestProto,
  type TransactionProto,
} from "../../shared/ledger";
import { decString, netPositions, sellShortfall, type BookFilter } from "./book";
import type { Store } from "./store";

export class MockError extends Error {
  constructor(public code: status, message: string) {
    super(message);
  }
}

const invalid = (message: string) => new MockError(status.INVALID_ARGUMENT, message);
const idOf = (u: UUIDProto | undefined) => UUID.fromUUIDProto(u)?.toString() ?? "";
const fieldName = (f: number) => enumName(FieldProto, f);

/** The live services reject an as_of without a time zone; so does the mock. */
function requireAsOf(asOf: LocalTimestampProto | undefined, rpc: string): number {
  if (!asOf?.getTimestamp()) throw invalid(`${rpc}: as_of is required`);
  if (!asOf.getTimeZone()) throw invalid(`${rpc}: as_of has no time_zone`);
  return timestampMillis(asOf);
}

function packedBytes(f: FieldMapEntry): Uint8Array {
  const b = f.getFieldValuePacked()?.getValue_asU8();
  if (!b) throw invalid(`filter on ${fieldName(f.getField())} has no packed value`);
  return b;
}

function requireEquals(f: FieldMapEntry, rpc: string) {
  if (f.getOperator() !== PositionFilterOperator.EQUALS) {
    throw invalid(
      `${rpc}: the mock supports only EQUALS on ${fieldName(f.getField())}, not ${enumName(PositionFilterOperator, f.getOperator())}`
    );
  }
}

// ------------------------------------------------------------ Security.Search

export function securitySearch(store: Store, request: QuerySecurityRequestProto): QuerySecurityResponseProto[] {
  requireAsOf(request.getAsOf(), "Security.Search");
  const filters = request.getSearchSecurityInput()?.getFiltersList() ?? [];
  if (!filters.length) {
    throw invalid("Security.Search: the mock needs an IDENTIFIER or SECURITY_ID filter (it does not list everything)");
  }
  const tests = filters.map((f) => {
    requireEquals(f, "Security.Search");
    if (f.getField() === FieldProto.IDENTIFIER) {
      const want = IdentifierProto.deserializeBinary(packedBytes(f));
      return (s: (typeof store.securities)[number]) =>
        s
          .getIdentifiersList()
          .some((i) => i.getIdentifierType() === want.getIdentifierType() && i.getIdentifierValue() === want.getIdentifierValue());
    }
    if (f.getField() === FieldProto.SECURITY_ID) {
      const want = idOf(UUIDProto.deserializeBinary(packedBytes(f)));
      return (s: (typeof store.securities)[number]) => idOf(s.getUuid()) === want;
    }
    throw invalid(`Security.Search: the mock does not filter on ${fieldName(f.getField())} (IDENTIFIER and SECURITY_ID only)`);
  });
  const response = stampOwn(new QuerySecurityResponseProto());
  response.setQuerySecurityInput(request);
  response.setSecurityResponseList(store.securities.filter((s) => tests.every((t) => t(s))));
  return [response];
}

// ------------------------------------------------------------ Price.Search

/** price-service's default row cap when `limit` is unset (src/service/grpc.rs). */
export const DEFAULT_PRICE_LIMIT = 1000;

function limitWarning(limit: number): SummaryProto {
  const w = new WarningProto().setDetail(
    new MessageProto()
      .setMessageForUser(`Results limited to ${limit} records`)
      .setMessageForDeveloper(`No limit was set, so a default of ${limit} records applies.`)
  );
  return new SummaryProto().setWarningsList([w]);
}

export function priceSearch(store: Store, request: QueryPriceRequestProto): QueryPriceResponseProto[] {
  const asOf = requireAsOf(request.getAsOf(), "Price.Search");
  if (request.hasDateRange()) throw invalid("Price.Search: the mock holds one price per security; date_range is not supported");
  const filters = request.getSearchPriceInput()?.getFiltersList() ?? [];
  const ids = filters.map((f) => {
    requireEquals(f, "Price.Search");
    if (f.getField() !== FieldProto.SECURITY_ID) {
      throw invalid(`Price.Search: the mock filters on SECURITY_ID only, not ${fieldName(f.getField())}`);
    }
    return idOf(UUIDProto.deserializeBinary(packedBytes(f)));
  });
  if (!ids.length) throw invalid("Price.Search: the mock needs a SECURITY_ID filter");
  const limit = request.getLimit() >= 1 ? request.getLimit() : DEFAULT_PRICE_LIMIT;
  const prices = store.prices
    .filter((p) => ids.includes(idOf(p.getSecurity()?.getUuid())) && timestampMillis(p.getAsOf()) <= asOf)
    .sort((a, b) => timestampMillis(b.getAsOf()) - timestampMillis(a.getAsOf()))
    .slice(0, limit);
  const response = stampOwn(new QueryPriceResponseProto());
  response.setPriceResponseList(prices);
  if (request.getLimit() < 1) response.setErrorsOrWarnings(limitWarning(DEFAULT_PRICE_LIMIT));
  return [response];
}

// ------------------------------------------------------------ Portfolio.Search

export function portfolioSearch(store: Store, request: QueryPortfolioRequestProto): QueryPortfolioResponseProto[] {
  const name = request.getNameFilter();
  if (!name) throw invalid("Portfolio.Search: the mock implements name_filter only");
  const response = stampOwn(new QueryPortfolioResponseProto());
  response.setQueryPortfolioRequest(request);
  response.setPortfolioResponseList(
    store.portfolios.filter((p) => p.getPortfolioName().toLowerCase().includes(name.toLowerCase()))
  );
  return [response];
}

// ------------------------------------------------------------ Transaction.CreateOrUpdate

function isValidDecimal(d: DecimalValueProto | undefined): boolean {
  if (!d || isUnsetDecimal(d)) return false;
  try {
    decodeDecimal(d);
    return true;
  } catch {
    return false;
  }
}

/** The ledger's ENFORCED_MODEL_FIELDS: of ledger-models' rules, only these two. */
const ENFORCED_MODEL_FIELDS = ["security.bond_details.face_value", "price.price_type"];

/**
 * ledger-service's validateCreateRequest: the user message of each error,
 * in its order. An empty list means the request may be processed.
 */
export function validateCreateRequest(request: CreateTransactionRequestProto): string[] {
  const errors: string[] = [];
  const t = request.getCreateTransactionInput();
  if (!t) return ["Request to create transaction failed as no security was provided"];
  if (t.getTransactionType() === TransactionTypeProto.UNKNOWN) {
    errors.push("The transaction needs a type (BUY, SELL, etc), so that tax lots can be calculated, It wasn't provided");
  }
  if (t.getPositionStatus() === PositionStatusProto.UNKNOWN) {
    errors.push(
      "The transaction needs a position status (INTENDED, EXECUTED, etc), so that positions can be calculated, It wasn't provided"
    );
  }
  const price = t.getPrice();
  if (!price) errors.push("price is required for transaction creation");
  else if (price.getIsLink()) {
    // The mock has no price cache to resolve a link from.
    errors.push("price is a link (is_link) to a price this service cannot resolve; send the full price with price.price set");
  } else if (!isValidDecimal(price.getPrice())) errors.push("price.price is missing or not a valid decimal");
  if (!isValidDecimal(t.getQuantity())) errors.push("quantity is missing or not a valid decimal");
  const security = t.getSecurity();
  if (security) {
    const productType = enumName(ProductTypeProto, security.getProductType());
    if (instrumentTypeOf(productType) === "REFERENCE_INDEX") {
      errors.push(
        `Transactions are not allowed against REFERENCE_INDEX productTypes — '${productType}' is observational, not positionable.`
      );
    }
  }
  const violations = validateTransactionRules(t).filter((v) => ENFORCED_MODEL_FIELDS.includes(v.getField()));
  if (violations.length) errors.push(violations.map((v) => `${v.getField()}: ${v.getMessage()}`).join("; "));
  return errors;
}

/** What the ledger's models need beyond validateCreateRequest (it answers a missing one with this message). */
function missingRequired(t: TransactionProto): string | undefined {
  const missing = [
    !t.getSecurity() && "security",
    !t.getPortfolio()?.getUuid() && "portfolio",
    !isoOfLocalDate(t.getTradeDate()) && "trade_date",
    !isoOfLocalDate(t.getSettlementDate()) && "settlement_date",
  ].filter(Boolean);
  return missing.length ? `transaction is missing a required field (${missing.join(", ")})` : undefined;
}

export function createTransaction(
  store: Store,
  request: CreateTransactionRequestProto,
  newId: () => string = randomUUID
): CreateTransactionResponseProto {
  if (!request.hasCreateTransactionInput()) throw invalid("There was no transaction provided in the request");
  const errors = validateCreateRequest(request);
  if (errors.length) {
    throw invalid(
      `There was an error with the requests. Please call the validate endpoint to see granular errors: ${errors.join("; ")}`
    );
  }
  const t = request.getCreateTransactionInput()!.cloneMessage();
  const missing = missingRequired(t);
  if (missing) throw invalid(missing);
  if (t.getTransactionType() !== TransactionTypeProto.BUY && t.getTransactionType() !== TransactionTypeProto.SELL) {
    throw new MockError(
      status.UNIMPLEMENTED,
      `the mock books BUY and SELL only, not ${enumName(TransactionTypeProto, t.getTransactionType())}`
    );
  }
  const shortfall = sellShortfall(store.transactions, t);
  if (shortfall) throw new MockError(status.FAILED_PRECONDITION, shortfall);
  if (!t.getUuid()?.getRawUuid_asU8().length) t.setUuid(new UUID(UUID.fromString(newId())).toUUIDProto());
  store.transactions.push(t);
  const response = stampOwn(new CreateTransactionResponseProto());
  response.setCreateTransactionRequest(request);
  response.setTransactionResponse(t);
  return response;
}

// ------------------------------------------------------------ Transaction.Search

/** ledger-service's default when `limit` is unset, and its warning. */
export const DEFAULT_TRANSACTION_LIMIT = 1000;

function portfolioFilter(filter: PositionFilterProto | undefined, rpc: string, extra: number[] = []): BookFilter {
  const out: BookFilter = {};
  for (const f of filter?.getFiltersList() ?? []) {
    if (f.getField() === FieldProto.PORTFOLIO_NAME) {
      requireEquals(f, rpc);
      out.portfolioName = f.getStringValue();
    } else if (f.getField() === FieldProto.PORTFOLIO_ID) {
      requireEquals(f, rpc);
      out.portfolioId = idOf(UUIDProto.deserializeBinary(packedBytes(f)));
    } else if (f.getField() === FieldProto.TRADE_DATE && extra.includes(FieldProto.TRADE_DATE)) {
      if (f.getOperator() !== PositionFilterOperator.LESS_THAN_OR_EQUALS) {
        throw invalid(`${rpc}: the mock supports TRADE_DATE LESS_THAN_OR_EQUALS only`);
      }
      out.tradeDateOnOrBefore = isoOfLocalDate(LocalDateProto.deserializeBinary(packedBytes(f)));
    } else {
      throw invalid(`${rpc}: the mock does not filter on ${fieldName(f.getField())}`);
    }
  }
  return out;
}

export function transactionSearch(store: Store, request: QueryTransactionRequestProto): QueryTransactionResponseProto[] {
  const asOf = requireAsOf(request.getAsOf(), "Transaction.Search");
  if (request.getUuidsList().length) throw invalid("Transaction.Search: the mock does not search by uuids");
  const f = portfolioFilter(request.getSearchTransactionInput(), "Transaction.Search");
  const limit = request.getLimit() >= 1 ? request.getLimit() : DEFAULT_TRANSACTION_LIMIT;
  const matches = store.transactions.filter((t) => {
    const p = t.getPortfolio();
    if (f.portfolioName !== undefined && p?.getPortfolioName() !== f.portfolioName) return false;
    if (f.portfolioId !== undefined && idOf(p?.getUuid()) !== f.portfolioId) return false;
    return !(timestampMillis(t.getAsOf()) > asOf);
  });
  const response = stampOwn(new QueryTransactionResponseProto());
  response.setTransactionResponseList(matches.slice(0, limit));
  if (request.getLimit() < 1) response.setErrorsOrWarnings(limitWarning(DEFAULT_TRANSACTION_LIMIT));
  return [response];
}

// ------------------------------------------------------------ Position.Search

export const POSITION_FIELDS_SUPPORTED: number[] = [
  FieldProto.SECURITY_ID,
  FieldProto.IDENTIFIER,
  FieldProto.PRODUCT_TYPE,
  FieldProto.PORTFOLIO_NAME,
  FieldProto.PORTFOLIO_ID,
];

function fieldEntry(field: number, packed: ReturnType<typeof pack>): FieldMapEntry {
  return new FieldMapEntry().setField(field as FieldProto).setFieldValuePacked(packed);
}

export function positionSearch(store: Store, request: QueryPositionRequestProto): QueryPositionResponseProto[] {
  const asOf = requireAsOf(request.getAsOf(), "Position.Search");
  if (request.getPositionType() !== PositionTypeProto.TRANSACTION) {
    throw new MockError(status.UNIMPLEMENTED, "Position.Search: the mock derives TRANSACTION positions only (no tax lots)");
  }
  if (request.getPositionView() !== PositionViewProto.DEFAULT_VIEW) {
    throw new MockError(status.UNIMPLEMENTED, "Position.Search: the mock serves DEFAULT_VIEW only");
  }
  const badMeasure = request.getMeasuresList().find((m) => m !== MeasureProto.DIRECTED_QUANTITY);
  if (badMeasure !== undefined) {
    throw invalid(`Position.Search: the mock computes DIRECTED_QUANTITY only, not ${enumName(MeasureProto, badMeasure)}`);
  }
  const badField = request.getFieldsList().find((f) => !POSITION_FIELDS_SUPPORTED.includes(f));
  if (badField !== undefined) throw invalid(`Position.Search: the mock does not return field ${fieldName(badField)}`);
  const filter = { ...portfolioFilter(request.getFilterFields(), "Position.Search", [FieldProto.TRADE_DATE]), asOfMs: asOf };

  const positions = netPositions(store.transactions, filter, (t) => timestampMillis(t.getAsOf())).map((row) => {
    const p = stampOwn(new PositionProto());
    p.setPositionType(PositionTypeProto.TRANSACTION);
    p.setPositionView(PositionViewProto.DEFAULT_VIEW);
    p.setFieldsList(
      request.getFieldsList().map((f) => {
        switch (f) {
          case FieldProto.SECURITY_ID:
            return fieldEntry(f, pack(new UUID(UUID.fromString(row.securityId))));
          case FieldProto.PORTFOLIO_ID:
            return fieldEntry(f, pack(new UUID(UUID.fromString(row.portfolioId))));
          case FieldProto.IDENTIFIER: {
            const id = row.security.getIdentifiersList()[0];
            const e = new FieldMapEntry().setField(f as FieldProto);
            if (id) e.setFieldValuePacked(packIdentifier(id));
            return e;
          }
          case FieldProto.PRODUCT_TYPE:
            return fieldEntry(f, pack(enumName(ProductTypeProto, row.security.getProductType())));
          default:
            return fieldEntry(f, pack(row.portfolioName));
        }
      })
    );
    p.setMeasuresList(
      request
        .getMeasuresList()
        .map((m) => new MeasureMapEntry().setMeasure(m).setMeasureDecimalValue(toDecimalProto(decString(row.quantity))))
    );
    return p;
  });
  const response = stampOwn(new QueryPositionResponseProto());
  response.setPositionRequest(request);
  response.setPositionsList(positions);
  return [response];
}

/** An IdentifierProto packed as Any, as the ledger sends an IDENTIFIER field. */
function packIdentifier(id: IdentifierProto) {
  return pack({ proto: id } as unknown as Parameters<typeof pack>[0]);
}

