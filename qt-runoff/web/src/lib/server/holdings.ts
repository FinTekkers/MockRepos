/**
 * Loads the holdings: the SOMA portfolio's positions, and the terms of the
 * securities maturing within the horizon. Two RPCs, the same ones a live
 * version would make:
 *
 * 1. Position.Search (ledger): the portfolio's open positions on `asOf`, by
 *    SECURITY_ID × IDENTIFIER × PRODUCT_TYPE × MATURITY_DATE, with
 *    DIRECTED_QUANTITY (face, par).
 * 2. Per Treasury maturing within the horizon's months: Security.Search
 *    (SECURITY_ID EQUALS, ledger) for its coupon rate, shown in the
 *    drill-down. Positions maturing later need no terms.
 *
 * The request builders are exported: scripts/record.ts runs this same load
 * against the live services through a recording proxy, so the mock holds
 * exactly the requests the page sends. (Adapted from cash-ladder/: no
 * INFLATION_COMPENSATION, terms for the horizon only.)
 */
import {
  FieldProto,
  MeasureProto,
  Position,
  PositionFilter,
  PositionFilterOperator,
  PositionTypeProto,
  PositionViewProto,
  QueryPositionRequest,
  QuerySecurityRequestProto,
  UUID,
  ZonedDateTime,
  decimalString,
  stampOwn,
  type PositionProto,
  type QueryPositionRequestProto,
  type SecurityProto,
} from "../../../../shared/ledger";
import { bucketOf, type Holding } from "../runoff/runoff";
import { searchPositions, searchSecurities } from "./grpc";

export const PORTFOLIO_NAME = "Federal Reserve SOMA Holdings";

export const POSITION_FIELDS = [
  FieldProto.SECURITY_ID,
  FieldProto.IDENTIFIER,
  FieldProto.PRODUCT_TYPE,
  FieldProto.MATURITY_DATE,
];
export const POSITION_MEASURES = [MeasureProto.DIRECTED_QUANTITY];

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

/** 2. One security's terms. */
export function securityRequest(securityId: string, asOf: string) {
  const filter = new PositionFilter();
  filter.addEqualsFilter(FieldProto.SECURITY_ID, new UUID(UUID.fromString(securityId)));
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setSearchSecurityInput(filter.toProto());
  request.setAsOf(asOfTime(asOf).toProto());
  return request;
}

/** A field's value, or undefined when the position has no such field
 * (the cash row has no maturity, for one). */
function field(p: Position, f: number): any {
  return p.getFields().some((e) => e.getField() === f) ? p.getFieldValue(f as FieldProto) : undefined;
}

const measure = (proto: PositionProto, m: number) =>
  decimalString(proto.getMeasuresList().find((e) => e.getMeasure() === m)?.getMeasureDecimalValue()) || "0";

/** A Position.Search row, before its terms are known. */
export function heldPosition(proto: PositionProto): Holding & { securityId: string } {
  const p = new Position(proto);
  const id = field(p, FieldProto.IDENTIFIER);
  const maturity = field(p, FieldProto.MATURITY_DATE);
  return {
    securityId: String(field(p, FieldProto.SECURITY_ID) ?? ""),
    cusip: String(id?.getIdentifierValue?.() ?? id ?? "").replace(/^CUSIP:/, ""),
    productType: String(field(p, FieldProto.PRODUCT_TYPE) ?? ""),
    maturity: maturity instanceof Date ? maturity.toISOString().slice(0, 10) : "",
    face: Number(measure(proto, MeasureProto.DIRECTED_QUANTITY)),
    couponRate: null,
  };
}

/** A SecurityProto's coupon rate, in percent (0 for bills). */
export function couponRateOf(security: SecurityProto): number {
  return Number(decimalString(security.getBondDetails()?.getCouponRate()) || 0);
}

/** Positions that get a Security.Search: a Treasury maturing in one of
 * `months` (YYYY-MM), after `asOf`. */
export const needsTerms = (h: Holding & { securityId: string }, asOf: string, months: string[]) =>
  Boolean(h.securityId) && bucketOf(h.productType) !== null && h.maturity > asOf && months.includes(h.maturity.slice(0, 7));

/** The holdings on `asOf`, with coupon rates for those maturing in
 * `months`. Position.Search failing throws, and so does a Security.Search
 * that fails or finds nothing. */
export async function loadHoldings(
  asOf: string,
  months: string[]
): Promise<{ positions: number; holdings: (Holding & { securityId: string })[] }> {
  const holdings = (await searchPositions(positionRequest(asOf))).map(heldPosition);
  const todo = holdings.filter((h) => needsTerms(h, asOf, months));
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const h = todo[next++];
      const security = (await searchSecurities(securityRequest(h.securityId, asOf))).flatMap((r) =>
        r.getSecurityResponseList()
      )[0];
      if (!security) throw new Error(`Security.Search found no security ${h.securityId} (${h.cusip})`);
      h.couponRate = couponRateOf(security);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { positions: holdings.length, holdings };
}
