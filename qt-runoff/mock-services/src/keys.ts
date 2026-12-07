/**
 * How the mock finds a recorded answer: by the request itself. The key is
 * the SHA-256 of the request message's binary encoding. The page's requests
 * carry no clock or random field (stampOwn sets only object_type and the
 * schema version; every as_of is the holdings' date), so the same inputs always
 * give the same bytes.
 *
 * The summaries are the readable fields written next to each recording in
 * data/ (the `proto` / `response` base64 is the data). mock-services/test
 * checks every data line's summary equals the summary of its decoded
 * message.
 */
import { createHash } from "node:crypto";
import {
  CouponFrequencyProto,
  FieldProto,
  MeasureProto,
  Position,
  ProductTypeProto,
  UUID,
  decimalString,
  enumName,
  type PositionProto,
  type QuerySecurityResponseProto,
} from "../../shared/ledger";

export function requestKey(request: { serializeBinary(): Uint8Array }): string {
  return createHash("sha256").update(request.serializeBinary()).digest("hex");
}

export const measureName = (m: number) => enumName(MeasureProto, m);

const iso = (d: { getYear(): number; getMonth(): number; getDay(): number } | undefined) =>
  d && d.getYear()
    ? `${d.getYear()}-${String(d.getMonth()).padStart(2, "0")}-${String(d.getDay()).padStart(2, "0")}`
    : "";

/** A field's value, or undefined when the position has no such field
 * (the cash row has no maturity, for one). */
function field(p: Position, f: number): any {
  return p.getFields().some((e) => e.getField() === f) ? p.getFieldValue(f as FieldProto) : undefined;
}

/** One Position.Search row: its fields and measures by name. */
export function positionSummary(proto: PositionProto): Record<string, string> {
  const p = new Position(proto);
  const id = field(p, FieldProto.IDENTIFIER);
  const maturity = field(p, FieldProto.MATURITY_DATE);
  const out: Record<string, string> = {
    securityId: String(field(p, FieldProto.SECURITY_ID) ?? ""),
    identifier: id ? String(id) : "",
    productType: String(field(p, FieldProto.PRODUCT_TYPE) ?? ""),
    maturityDate: maturity instanceof Date ? maturity.toISOString().slice(0, 10) : "",
    issuer: String(field(p, FieldProto.SECURITY_ISSUER_NAME) ?? ""),
  };
  for (const m of proto.getMeasuresList()) {
    out[measureName(m.getMeasure())] = decimalString(m.getMeasureDecimalValue()) ?? "";
  }
  return out;
}

/** A Security.Search answer: each security's id, CUSIP, type, maturity, coupon, frequency and dated date. */
export function securitySummary(responses: QuerySecurityResponseProto[]) {
  return {
    securities: responses
      .flatMap((r) => r.getSecurityResponseList())
      .map((s) => ({
        securityId: UUID.fromUUIDProto(s.getUuid())?.toString() ?? "",
        ids: s.getIdentifiersList().map((i) => i.getIdentifierValue()).join(" "),
        productType: enumName(ProductTypeProto, s.getProductType()),
        maturity: iso(s.getBondDetails()?.getMaturityDate()),
        coupon: decimalString(s.getBondDetails()?.getCouponRate()) ?? "",
        frequency: enumName(CouponFrequencyProto, s.getBondDetails()?.getCouponFrequency() ?? 0),
        datedDate: iso(s.getBondDetails()?.getDatedDate()),
      })),
  };
}
