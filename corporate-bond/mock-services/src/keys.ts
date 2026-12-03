/**
 * How the mock valuation service finds a recorded response: by the request
 * itself. The key is the SHA-256 of the ValuationRequestProto's binary
 * encoding after two normalisations:
 *
 * - `asof_datetime` is cleared. The page's RunCorporateBondMeasures stamps
 *   it with the clock (ZonedDateTime.now()), and valuation-service ignores
 *   it when the request carries a settlement_convention, as every one of
 *   this page's requests does (valuation-service
 *   src/engine/decoder/mod.rs settlement_date_from_request: the convention's
 *   date wins and asof_datetime is never a fallback for it).
 * - the bond's clean price is re-encoded in its shortest form, so "85.0"
 *   and "85" (the same price, which the page passes through as typed) find
 *   the same recording.
 *
 * Everything else (stampOwn's object type and schema version, the security
 * from the ledger, the measures, the DIRECTED_QUANTITY, the trade date,
 * lag and calendar) carries no clock or random field, so the same inputs
 * always give the same key.
 *
 * summarizeValuationRequest is the readable form kept next to each
 * recording in data/valuation.jsonl, and named in the mock's "input not in
 * the mock recording" error.
 */
import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import {
  MeasureProto,
  ValuationRequestProto,
  decimalString,
  encodeDecimal,
  parseDecimalString,
} from "../../shared/ledger";

type Request = InstanceType<typeof ValuationRequestProto>;

/** `value` in its shortest decimal form: "85.000" → "85". */
export function shortestDecimal(value: string): string {
  return new Decimal(value).toFixed();
}

export function valuationKey(request: Request): string {
  const copy = ValuationRequestProto.deserializeBinary(request.serializeBinary());
  copy.clearAsofDatetime();
  const bond = copy.getProductInput()?.getBond();
  const clean = decimalString(bond?.getCleanPrice());
  if (bond && clean) {
    bond.setCleanPrice(encodeDecimal(parseDecimalString(shortestDecimal(clean))));
  }
  return createHash("sha256").update(copy.serializeBinary()).digest("hex");
}

export const measureName = (m: number) =>
  Object.keys(MeasureProto).find((k) => (MeasureProto as Record<string, number>)[k] === m) ?? String(m);

const isoDate = (d: { getYear(): number; getMonth(): number; getDay(): number } | undefined) =>
  d && d.getYear()
    ? `${d.getYear()}-${String(d.getMonth()).padStart(2, "0")}-${String(d.getDay()).padStart(2, "0")}`
    : null;

export function summarizeValuationRequest(request: Request) {
  const bond = request.getProductInput()?.getBond();
  const convention = request.getSettlementConvention();
  return {
    measures: request.getMeasuresList().map(measureName),
    arm: request.getProductInput()?.getInputCase() ?? null,
    isin:
      bond
        ?.getSecurity()
        ?.getIdentifiersList()
        .map((i) => i.getIdentifierValue())
        .join(" ") ?? null,
    cleanPrice: decimalString(bond?.getCleanPrice()) ?? null,
    tradeDate: isoDate(convention?.getTradeDate()),
    settlement: convention
      ? `T+${convention.getSettlementLagBusinessDays()} ${convention.getCalendarId()}`
      : null,
    directedQuantity:
      request
        .getPositionInput()
        ?.getMeasuresList()
        .map((e) => decimalString(e.getMeasureDecimalValue()))
        .join(" ") || null,
  };
}
