/**
 * The one place this project loads @fintekkers/ledger-models (pinned in
 * ../package.json): the generated google-protobuf message classes, the
 * grpc-js service definitions and clients, and the wrappers. The mock gRPC
 * server (mock-services/), the recorder (scripts/) and the web app's server
 * code (web/src/lib/server/) all import from here, so they always share one
 * copy and one version of the package.
 *
 * Why require(): the package is CommonJS, and its generated *_pb.js files
 * export through goog.object.extend, which Node's ESM named-import
 * detection cannot see. createRequire works the same under tsx, vitest and
 * Vite SSR. Deep paths keep the package's index.js (which logs "Done") and
 * its unrelated services out of the process.
 *
 * Each class is exported as a value and, under the same name, as its
 * instance type; each enum as its object and its value type (as in
 * corporate-bond/). The generated grpc-js service definitions, which only
 * the mock server needs, are `PositionService`, `SecurityServiceDef` and
 * `ValuationServiceDef`.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";

// ------------------------------------------------- services (grpc-js)
export const { PositionService, PositionClient } = require(
  `${LM}/fintekkers/services/position-service/position_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js");
export type PositionClient = InstanceType<typeof PositionClient>;
export const { SecurityService: SecurityServiceDef, SecurityClient } = require(
  `${LM}/fintekkers/services/security-service/security_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js");
export type SecurityClient = InstanceType<typeof SecurityClient>;
export const { ValuationService: ValuationServiceDef, ValuationClient } = require(
  `${LM}/fintekkers/services/valuation-service/valuation_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js");
export type ValuationClient = InstanceType<typeof ValuationClient>;
export const { PriceService, PriceClient } = require(
  `${LM}/fintekkers/services/price-service/price_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js");
export type PriceClient = InstanceType<typeof PriceClient>;

// ------------------------------------------------- requests / responses
export const { QueryPositionRequestProto } = require(
  `${LM}/fintekkers/requests/position/query_position_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb.js");
export type QueryPositionRequestProto = InstanceType<typeof QueryPositionRequestProto>;
export const { QueryPositionResponseProto } = require(
  `${LM}/fintekkers/requests/position/query_position_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb.js");
export type QueryPositionResponseProto = InstanceType<typeof QueryPositionResponseProto>;
export const { QuerySecurityRequestProto } = require(
  `${LM}/fintekkers/requests/security/query_security_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js");
export type QuerySecurityRequestProto = InstanceType<typeof QuerySecurityRequestProto>;
export const { QuerySecurityResponseProto } = require(
  `${LM}/fintekkers/requests/security/query_security_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_response_pb.js");
export type QuerySecurityResponseProto = InstanceType<typeof QuerySecurityResponseProto>;
export const { QueryPriceRequestProto } = require(
  `${LM}/fintekkers/requests/price/query_price_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js");
export type QueryPriceRequestProto = InstanceType<typeof QueryPriceRequestProto>;
export const { QueryPriceResponseProto } = require(
  `${LM}/fintekkers/requests/price/query_price_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_response_pb.js");
export type QueryPriceResponseProto = InstanceType<typeof QueryPriceResponseProto>;
export const { ValuationRequestProto } = require(
  `${LM}/fintekkers/requests/valuation/valuation_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_request_pb.js");
export type ValuationRequestProto = InstanceType<typeof ValuationRequestProto>;
export const { ValuationResponseProto } = require(
  `${LM}/fintekkers/requests/valuation/valuation_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_response_pb.js");
export type ValuationResponseProto = InstanceType<typeof ValuationResponseProto>;
export const { RequestOperationTypeProto } = require(
  `${LM}/fintekkers/requests/util/operation_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/operation_pb.js");
export const { SummaryProto } = require(
  `${LM}/fintekkers/requests/util/errors/summary_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb.js");
export type SummaryProto = InstanceType<typeof SummaryProto>;

// ------------------------------------------------- models
export const { PositionProto, PositionTypeProto, PositionViewProto } = require(
  `${LM}/fintekkers/models/position/position_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js");
export type PositionProto = InstanceType<typeof PositionProto>;
export const { FieldProto } = require(
  `${LM}/fintekkers/models/position/field_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js");
export type FieldProto = (typeof FieldProto)[keyof typeof FieldProto];
export const { MeasureProto } = require(
  `${LM}/fintekkers/models/position/measure_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js");
export type MeasureProto = (typeof MeasureProto)[keyof typeof MeasureProto];
export const { PositionFilterOperator, FieldMapEntry, MeasureMapEntry } = require(
  `${LM}/fintekkers/models/position/position_util_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js");
export type FieldMapEntry = InstanceType<typeof FieldMapEntry>;
export type MeasureMapEntry = InstanceType<typeof MeasureMapEntry>;
export const { PositionFilterProto } = require(
  `${LM}/fintekkers/models/position/position_filter_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_filter_pb.js");
export type PositionFilterProto = InstanceType<typeof PositionFilterProto>;
export const { SecurityProto } = require(
  `${LM}/fintekkers/models/security/security_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js");
export type SecurityProto = InstanceType<typeof SecurityProto>;
export const { ProductTypeProto } = require(
  `${LM}/fintekkers/models/security/product_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js");
export const { IdentifierProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js");
export type IdentifierProto = InstanceType<typeof IdentifierProto>;
export const { IdentifierTypeProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js");
export const { PriceProto } = require(
  `${LM}/fintekkers/models/price/price_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js");
export type PriceProto = InstanceType<typeof PriceProto>;
export const { LocalDateProto } = require(
  `${LM}/fintekkers/models/util/local_date_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js");
export type LocalDateProto = InstanceType<typeof LocalDateProto>;
export const { LocalTimestampProto } = require(
  `${LM}/fintekkers/models/util/local_timestamp_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js");
export type LocalTimestampProto = InstanceType<typeof LocalTimestampProto>;
export const { UUIDProto } = require(
  `${LM}/fintekkers/models/util/uuid_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js");
export type UUIDProto = InstanceType<typeof UUIDProto>;
export const { DecimalValueProto } = require(
  `${LM}/fintekkers/models/util/decimal_value_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/decimal_value_pb.js");
export type DecimalValueProto = InstanceType<typeof DecimalValueProto>;

// ------------------------------------------------- wrappers
export const { Position } = require(
  `${LM}/wrappers/models/position/position.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/position/position.js");
export type Position = InstanceType<typeof Position>;
export const { PositionFilter } = require(
  `${LM}/wrappers/models/position/positionfilter.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/position/positionfilter.js");
export type PositionFilter = InstanceType<typeof PositionFilter>;
export const { QueryPositionRequest } = require(
  `${LM}/wrappers/requests/position/QueryPositionRequest.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest.js");
export type QueryPositionRequest = InstanceType<typeof QueryPositionRequest>;
export const { ZonedDateTime } = require(
  `${LM}/wrappers/models/utils/datetime.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js");
export type ZonedDateTime = InstanceType<typeof ZonedDateTime>;
export const { UUID } = require(
  `${LM}/wrappers/models/utils/uuid.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/uuid.js");
export type UUID = InstanceType<typeof UUID>;
export const { stampOwn } = require(
  `${LM}/wrappers/util/object-types.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/util/object-types.js");
export const { decodeDecimal, encodeDecimal, isUnsetDecimal, parseDecimalString, toCanonicalString } =
  require(
    `${LM}/wrappers/models/utils/decimal.js`
  ) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/decimal.js");
export const { armFor, checkProductInput, forSecurity, measuresForArm, requiredMarketData } = require(
  `${LM}/wrappers/models/security/product_inputs.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/product_inputs.js");

/** A DecimalValueProto's exact decimal string; "" when unset, undefined when absent. */
export function decimalString(proto: DecimalValueProto | null | undefined): string | undefined {
  if (!proto) return undefined;
  if (isUnsetDecimal(proto)) return "";
  return toCanonicalString(decodeDecimal(proto));
}

/** "1.50" → a DecimalValueProto (unscaled 150, scale 2). */
export function toDecimalProto(value: string): DecimalValueProto {
  return encodeDecimal(parseDecimalString(value));
}

/** A LocalTimestampProto's instant in ms; NaN when unset. */
export function timestampMillis(ts: LocalTimestampProto | undefined): number {
  const t = ts?.getTimestamp();
  return t ? t.getSeconds() * 1000 + Math.floor(t.getNanos() / 1e6) : NaN;
}

/** An enum's name from its generated JS object (which has no reverse map). */
export function enumName(names: object, value: number): string {
  const hit = Object.entries(names).find(([, v]) => v === value);
  return hit ? hit[0] : String(value);
}
