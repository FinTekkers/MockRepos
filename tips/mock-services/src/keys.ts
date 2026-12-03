/**
 * How the mock valuation service finds a recorded response: by the
 * request itself. The key is the SHA-256 of the ValuationRequestProto's
 * binary encoding. The page's requests carry no clock or random field
 * (stampOwn sets only object_type and the schema version; asof_datetime is
 * the price date), so the same inputs always give the same bytes.
 *
 * summarizeValuationRequest is the readable form kept next to each
 * recording in data/valuation.jsonl, and named in the mock's
 * "input not in the mock recording" error.
 */
import { createHash } from "node:crypto";
import {
  MeasureProto,
  decimalString,
  timestampMillis,
  type ValuationRequestProto,
} from "../../shared/ledger";

export function valuationKey(request: ValuationRequestProto): string {
  return createHash("sha256").update(request.serializeBinary()).digest("hex");
}

const measureName = (m: number) =>
  Object.keys(MeasureProto).find((k) => (MeasureProto as Record<string, number>)[k] === m) ?? String(m);

export function summarizeValuationRequest(request: ValuationRequestProto) {
  const tips = request.getProductInput()?.getTips();
  const security = tips?.getSecurity();
  const at = timestampMillis(request.getAsofDatetime());
  const rate = tips?.getAssumedInflationRate();
  return {
    measures: request.getMeasuresList().map(measureName),
    arm: request.getProductInput()?.getInputCase(),
    cusip: security?.getIdentifiersList().map((i) => i.getIdentifierValue()).join(" "),
    asOf: Number.isNaN(at) ? null : new Date(at).toISOString(),
    cleanPrice: decimalString(tips?.getCleanPrice()) ?? null,
    cpiReadings:
      tips
        ?.getCpi()
        ?.getReadings()
        ?.getReadingsList()
        .map((r) => `${r.getYear()}-${String(r.getMonth()).padStart(2, "0")}=${decimalString(r.getValue())}`) ?? [],
    assumedInflationRate: rate ? decimalString(rate) || null : null,
    directedQuantity:
      request
        .getPositionInput()
        ?.getMeasuresList()
        .map((e) => decimalString(e.getMeasureDecimalValue()))
        .join(" ") || null,
  };
}
