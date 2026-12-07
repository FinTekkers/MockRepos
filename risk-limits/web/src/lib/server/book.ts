/**
 * Loads the book: the portfolio's positions with the valuation service's
 * risk for each. Four RPCs, the same ones a live version would make:
 *
 * 1. Position.Search (ledger): the portfolio's open positions on `asOf`, by
 *    SECURITY_ID × IDENTIFIER × PRODUCT_TYPE × MATURITY_DATE × ISSUER, with
 *    DIRECTED_QUANTITY (face).
 * 2. Selection: product types the valuation service prices from a clean
 *    price alone (no CPI-U or FRN fixings: see VALUED_PRODUCT_TYPES),
 *    maturing after `asOf`, the TOP_N largest by face. The rest of the
 *    portfolio is left out of the starter book (README: Data).
 * 3. Per selected position: Security.Search (SECURITY_ID EQUALS, ledger)
 *    for the security's terms, Price.Search (SECURITY_ID EQUALS, limit 1,
 *    price service) for its latest clean price on or before `asOf`.
 * 4. Valuation.RunValuation (valuation service): DV01, MODIFIED_DURATION and
 *    MARKET_VALUE for the position's face (position_input
 *    DIRECTED_QUANTITY), at that price, as of `asOf`.
 *
 * A position that cannot be valued (no security, no price within
 * PRICE_LOOKBACK_DAYS, a valuation error) stays in the book with
 * `unvalued` set and no risk; the monitor leaves it out.
 *
 * The request builders are exported: scripts/record.ts runs this same load
 * against the live services through a recording proxy, so the mock holds
 * exactly the requests the page sends, and the mock answers by request.
 */
import {
  FieldProto,
  MeasureMapEntry,
  MeasureProto,
  Position,
  PositionFilter,
  PositionFilterOperator,
  PositionProto,
  PositionTypeProto,
  PositionViewProto,
  PriceProto,
  QueryPositionRequest,
  QueryPriceRequestProto,
  QuerySecurityRequestProto,
  RequestOperationTypeProto,
  UUID,
  ValuationRequestProto,
  ZonedDateTime,
  checkProductInput,
  decimalString,
  forSecurity,
  stampOwn,
  timestampMillis,
  toDecimalProto,
  type QueryPositionRequestProto,
  type SecurityProto,
} from "../../../../shared/ledger";
import type { Book, BookRow } from "../risk/book";
import { runValuation, searchPositions, searchPrices, searchSecurities } from "./grpc";

export const PORTFOLIO_NAME = "Federal Reserve SOMA Holdings";

export const POSITION_FIELDS = [
  FieldProto.SECURITY_ID,
  FieldProto.IDENTIFIER,
  FieldProto.PRODUCT_TYPE,
  FieldProto.MATURITY_DATE,
  FieldProto.SECURITY_ISSUER_NAME,
];
export const POSITION_MEASURES = [MeasureProto.DIRECTED_QUANTITY];

/** The measures each valuation asks for. */
export const RISK_MEASURES = [MeasureProto.DV01, MeasureProto.MODIFIED_DURATION, MeasureProto.MARKET_VALUE];

/** Fixed-coupon Treasuries and bills: ledger-models' bond input type, which
 * needs only a clean price. TIPS (CPI-U) and FRNs (fixings) are left out of
 * the starter book. Extend here. */
export const VALUED_PRODUCT_TYPES = ["TREASURY_NOTE", "TREASURY_BOND", "TBILL"];

/** How many positions the book keeps, largest face first. */
export const TOP_N = 40;

/** A price older than this (days before asOf) is stale: the ledger's own
 * MARKET_VALUE lookback. */
export const PRICE_LOOKBACK_DAYS = 7;

/** The end of `asOf`'s UTC day, as every request's as_of. */
export function asOfTime(asOf: string): InstanceType<typeof ZonedDateTime> {
  return ZonedDateTime.from(new Date(`${asOf}T23:59:59Z`));
}

/** 1. The portfolio's positions on `asOf`. */
export function positionRequest(asOf: string, portfolio = PORTFOLIO_NAME): QueryPositionRequestProto {
  const [y, m, d] = asOf.split("-").map(Number);
  const filter = new PositionFilter();
  filter.addEqualsFilter(FieldProto.PORTFOLIO_NAME, portfolio);
  // Local midnight: the filter serialises a Date with local-time getters.
  filter.addFilter(FieldProto.TRADE_DATE, PositionFilterOperator.LESS_THAN_OR_EQUALS, new Date(y, m - 1, d));
  return new QueryPositionRequest(
    filter,
    PositionTypeProto.TRANSACTION,
    PositionViewProto.DEFAULT_VIEW,
    POSITION_FIELDS,
    POSITION_MEASURES,
    asOfTime(asOf)
  ).toProto();
}

const uuid = (id: string) => new UUID(UUID.fromString(id));

/** 3a. One security's terms. */
export function securityRequest(securityId: string, asOf: string) {
  const filter = new PositionFilter();
  filter.addEqualsFilter(FieldProto.SECURITY_ID, uuid(securityId));
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setSearchSecurityInput(filter.toProto());
  request.setAsOf(asOfTime(asOf).toProto());
  return request;
}

/** 3b. One security's latest price on or before `asOf`. */
export function priceRequest(securityId: string, asOf: string) {
  const filter = new PositionFilter();
  filter.addEqualsFilter(FieldProto.SECURITY_ID, uuid(securityId));
  const request = new QueryPriceRequestProto();
  stampOwn(request);
  request.setSearchPriceInput(filter.toProto());
  request.setAsOf(asOfTime(asOf).toProto());
  request.setLimit(1);
  return request;
}

/** 4. The position's risk at `cleanPrice`. */
export function valuationRequest(security: SecurityProto, cleanPrice: string, quantity: string, asOf: string) {
  const productInput = forSecurity(security, new PriceProto().setPrice(toDecimalProto(cleanPrice)), {});
  checkProductInput(productInput);
  const position = new PositionProto();
  stampOwn(position);
  position.addMeasures(
    new MeasureMapEntry().setMeasure(MeasureProto.DIRECTED_QUANTITY).setMeasureDecimalValue(toDecimalProto(quantity))
  );
  const request = new ValuationRequestProto();
  stampOwn(request);
  request.setOperationType(RequestOperationTypeProto.GET);
  request.setAsofDatetime(asOfTime(asOf).toProto());
  request.setProductInput(productInput);
  RISK_MEASURES.forEach((m) => request.addMeasures(m));
  request.setPositionInput(position);
  return request;
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** A Position.Search row, before valuation. */
export interface HeldPosition {
  securityId: string;
  cusip: string;
  productType: string;
  issuer: string;
  maturity: string;
  quantity: string;
}

/** A field's value, or undefined when the position has no such field
 * (the cash row has no maturity, for one). */
function field(p: Position, f: number): any {
  return p.getFields().some((e) => e.getField() === f) ? p.getFieldValue(f as FieldProto) : undefined;
}

export function heldPosition(proto: PositionProto): HeldPosition {
  const p = new Position(proto);
  const id = field(p, FieldProto.IDENTIFIER);
  const maturity = field(p, FieldProto.MATURITY_DATE);
  return {
    securityId: String(field(p, FieldProto.SECURITY_ID)),
    cusip: String(id?.getIdentifierValue?.() ?? id ?? ""),
    productType: String(field(p, FieldProto.PRODUCT_TYPE) ?? ""),
    issuer: String(field(p, FieldProto.SECURITY_ISSUER_NAME) ?? ""),
    maturity: maturity instanceof Date ? isoDate(maturity) : "",
    quantity: decimalString(
      proto.getMeasuresList().find((m) => m.getMeasure() === MeasureProto.DIRECTED_QUANTITY)?.getMeasureDecimalValue()
    ) ?? "0",
  };
}

/** 2. The starter book's positions: valued types, live, TOP_N by face. */
export function selectPositions(held: HeldPosition[], asOf: string, topN = TOP_N): HeldPosition[] {
  return held
    .filter((h) => VALUED_PRODUCT_TYPES.includes(h.productType) && h.maturity > asOf)
    .sort((a, b) => Math.abs(Number(b.quantity)) - Math.abs(Number(a.quantity)) || a.cusip.localeCompare(b.cusip))
    .slice(0, topN);
}

const errorText = (e: unknown) => (e as { details?: string })?.details || (e as Error)?.message || String(e);

/** 3 + 4 for one position. */
export async function valuePosition(h: HeldPosition, asOf: string): Promise<BookRow> {
  const row: BookRow = {
    ...h,
    quantity: Number(h.quantity),
    price: null,
    marketValue: null,
    modifiedDuration: null,
    dv01: null,
    raw: { quantity: h.quantity },
  };
  try {
    const security = (await searchSecurities(securityRequest(h.securityId, asOf))).flatMap((r) =>
      r.getSecurityResponseList()
    )[0];
    if (!security) return { ...row, unvalued: "security not found" };
    const price = (await searchPrices(priceRequest(h.securityId, asOf))).flatMap((r) => r.getPriceResponseList())[0];
    const priceAt = timestampMillis(price?.getAsOf());
    const cleanPrice = decimalString(price?.getPrice());
    if (!price || !cleanPrice || Date.parse(`${asOf}T23:59:59Z`) - priceAt > PRICE_LOOKBACK_DAYS * 864e5) {
      return { ...row, unvalued: `no price within ${PRICE_LOOKBACK_DAYS} days` };
    }
    const response = await runValuation(valuationRequest(security, cleanPrice, h.quantity, asOf));
    const results = new Map(
      response.getMeasureResultsList().map((e) => [e.getMeasure(), decimalString(e.getMeasureDecimalValue())])
    );
    const dv01 = results.get(MeasureProto.DV01);
    const md = results.get(MeasureProto.MODIFIED_DURATION);
    const mv = results.get(MeasureProto.MARKET_VALUE);
    if (!dv01 || !md || !mv) {
      return { ...row, price: Number(cleanPrice), raw: { ...row.raw, price: cleanPrice }, unvalued: "valuation returned no DV01, duration or market value" };
    }
    return {
      ...row,
      price: Number(cleanPrice),
      marketValue: Number(mv),
      modifiedDuration: Number(md),
      dv01: Number(dv01),
      raw: { quantity: h.quantity, price: cleanPrice, marketValue: mv, modifiedDuration: md, dv01 },
    };
  } catch (e) {
    return { ...row, unvalued: `valuation failed: ${errorText(e)}` };
  }
}

/** The whole book on `asOf`. Position.Search failing throws. */
export async function loadBook(asOf: string, topN = TOP_N): Promise<Book> {
  const held = (await searchPositions(positionRequest(asOf))).map(heldPosition);
  const selected = selectPositions(held, asOf, topN);
  // A few at a time: the order of the rows is the selection's.
  const rows: BookRow[] = new Array(selected.length);
  let next = 0;
  const worker = async () => {
    while (next < selected.length) {
      const i = next++;
      rows[i] = await valuePosition(selected[i], asOf);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return {
    asOf,
    portfolio: PORTFOLIO_NAME,
    selection: `The ${selected.length} largest of ${held.length} positions by face, among ${VALUED_PRODUCT_TYPES.join(", ")} maturing after ${asOf}`,
    rows,
  };
}
