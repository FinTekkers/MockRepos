/**
 * Loads the holdings: the SOMA portfolio's positions with each security's
 * terms. Two RPCs, the same ones a live version would make:
 *
 * 1. Position.Search (ledger): the portfolio's open positions on `asOf`, by
 *    SECURITY_ID × IDENTIFIER × PRODUCT_TYPE × MATURITY_DATE, with
 *    DIRECTED_QUANTITY (face) and INFLATION_COMPENSATION (TIPS; the service
 *    warns once per other row that it does not apply).
 * 2. Per position with a security and a maturity after `asOf`:
 *    Security.Search (SECURITY_ID EQUALS, ledger) for its coupon rate,
 *    coupon frequency and dated date.
 *
 * The request builders are exported: scripts/record.ts runs this same load
 * against the live services through a recording proxy, so the mock holds
 * exactly the requests the page sends. (Adapted from risk-limits/'s
 * server/book.ts: no prices or valuations.)
 */
import {
  CouponFrequencyProto,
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
import type { Holding } from "../ladder/cashflows";
import { searchPositions, searchSecurities } from "./grpc";

export const PORTFOLIO_NAME = "Federal Reserve SOMA Holdings";

export const POSITION_FIELDS = [
  FieldProto.SECURITY_ID,
  FieldProto.IDENTIFIER,
  FieldProto.PRODUCT_TYPE,
  FieldProto.MATURITY_DATE,
];
export const POSITION_MEASURES = [MeasureProto.DIRECTED_QUANTITY, MeasureProto.INFLATION_COMPENSATION];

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
export function heldPosition(proto: PositionProto): Omit<Holding, "terms"> {
  const p = new Position(proto);
  const id = field(p, FieldProto.IDENTIFIER);
  const maturity = field(p, FieldProto.MATURITY_DATE);
  return {
    securityId: String(field(p, FieldProto.SECURITY_ID) ?? ""),
    cusip: String(id?.getIdentifierValue?.() ?? id ?? "").replace(/^CUSIP:/, ""),
    productType: String(field(p, FieldProto.PRODUCT_TYPE) ?? ""),
    maturity: maturity instanceof Date ? maturity.toISOString().slice(0, 10) : "",
    face: Number(measure(proto, MeasureProto.DIRECTED_QUANTITY)),
    inflationCompensation: Number(measure(proto, MeasureProto.INFLATION_COMPENSATION)),
  };
}

const iso = (d: { getYear(): number; getMonth(): number; getDay(): number } | undefined) =>
  d && d.getYear() ? `${d.getYear()}-${String(d.getMonth()).padStart(2, "0")}-${String(d.getDay()).padStart(2, "0")}` : "";

/** Coupons a year for each CouponFrequencyProto (NO_COUPON, unknown: 0). */
export const PAYMENTS_PER_YEAR: Record<number, number> = {
  [CouponFrequencyProto.ANNUALLY]: 1,
  [CouponFrequencyProto.SEMIANNUALLY]: 2,
  [CouponFrequencyProto.QUARTERLY]: 4,
  [CouponFrequencyProto.MONTHLY]: 12,
};

/** The terms the ladder needs from a SecurityProto. */
export function termsOf(security: SecurityProto): NonNullable<Holding["terms"]> {
  const bond = security.getBondDetails();
  return {
    couponRate: Number(decimalString(bond?.getCouponRate()) || 0),
    couponFrequency: PAYMENTS_PER_YEAR[bond?.getCouponFrequency() ?? 0] ?? 0,
    datedDate: iso(bond?.getDatedDate()) || iso(bond?.getIssueDate()),
  };
}

/** Positions that get a Security.Search: a security, maturing after asOf. */
export const needsTerms = (h: Omit<Holding, "terms">, asOf: string) =>
  Boolean(h.securityId) && h.productType !== "CURRENCY" && h.maturity > asOf;

/** The holdings on `asOf`. Position.Search failing throws; a failed
 * Security.Search throws too (the ladder would silently lose coupons). */
export async function loadHoldings(asOf: string): Promise<{ positions: number; holdings: Holding[] }> {
  const held = (await searchPositions(positionRequest(asOf))).map(heldPosition);
  const holdings: Holding[] = held.map((h) => ({ ...h, terms: null }));
  const todo = holdings.filter((h) => needsTerms(h, asOf));
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const h = todo[next++];
      const security = (await searchSecurities(securityRequest(h.securityId, asOf))).flatMap((r) =>
        r.getSecurityResponseList()
      )[0];
      h.terms = security ? termsOf(security) : null;
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { positions: held.length, holdings };
}
