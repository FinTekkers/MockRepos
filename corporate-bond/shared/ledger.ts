/**
 * The one place this project loads @fintekkers/ledger-models (pinned in
 * ../package.json): the generated google-protobuf message classes, the
 * grpc-js service definitions and clients, and the wrappers the live page
 * uses. The mock gRPC server (mock-services/), the recorder (scripts/) and
 * the web app's server code (web/src/lib, imported as "$ledger") all import
 * from here, so they share one copy and one version of the package.
 *
 * Why require(): the package is CommonJS, and its generated *_pb.js files
 * export through goog.object.extend, which Node's ESM named-import
 * detection cannot see. createRequire works the same under tsx, vitest and
 * Vite SSR. Deep paths keep the package's index.js (which logs "Done") and
 * its unrelated services out of the process.
 *
 * Each class is exported as a value and, under the same name, as its
 * instance type; each enum as its object and its value type. So the code
 * copied from ui-service keeps its `import { SecurityProto }` /
 * `import type { SecurityProto }` usage unchanged apart from the path.
 *
 * Naming: ui-service's `SecurityService` is the wrapper client class
 * (wrappers/services/security-service). The generated grpc-js service
 * definitions, which only the mock server needs, are `SecurityServiceDef`,
 * `PriceService` and `ValuationServiceDef`.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";

export const { PriceService, PriceClient } = require(
  `${LM}/fintekkers/services/price-service/price_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js");
export type PriceClient = InstanceType<typeof PriceClient>;
export const { SecurityService: SecurityServiceDef, SecurityClient } = require(
  `${LM}/fintekkers/services/security-service/security_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js");
export type SecurityClient = InstanceType<typeof SecurityClient>;
export const { ValuationService: ValuationServiceDef, ValuationClient } = require(
  `${LM}/fintekkers/services/valuation-service/valuation_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js");
export type ValuationClient = InstanceType<typeof ValuationClient>;
export const { QueryPriceRequestProto, PriceHorizonProto, PriceFrequencyProto } = require(
  `${LM}/fintekkers/requests/price/query_price_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js");
export type QueryPriceRequestProto = InstanceType<typeof QueryPriceRequestProto>;
export type PriceHorizonProto = (typeof PriceHorizonProto)[keyof typeof PriceHorizonProto];
export type PriceFrequencyProto = (typeof PriceFrequencyProto)[keyof typeof PriceFrequencyProto];
export const { QueryPriceResponseProto } = require(
  `${LM}/fintekkers/requests/price/query_price_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_response_pb.js");
export type QueryPriceResponseProto = InstanceType<typeof QueryPriceResponseProto>;
export const { QuerySecurityRequestProto } = require(
  `${LM}/fintekkers/requests/security/query_security_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js");
export type QuerySecurityRequestProto = InstanceType<typeof QuerySecurityRequestProto>;
export const { QuerySecurityResponseProto } = require(
  `${LM}/fintekkers/requests/security/query_security_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_response_pb.js");
export type QuerySecurityResponseProto = InstanceType<typeof QuerySecurityResponseProto>;
export const { ValuationRequestProto } = require(
  `${LM}/fintekkers/requests/valuation/valuation_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_request_pb.js");
export type ValuationRequestProto = InstanceType<typeof ValuationRequestProto>;
export const { ValuationResponseProto } = require(
  `${LM}/fintekkers/requests/valuation/valuation_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_response_pb.js");
export type ValuationResponseProto = InstanceType<typeof ValuationResponseProto>;
export const { ProductInput, TipsInput, InflationIndexInput, MonthlyIndexReadings, MonthlyIndexReading, ReferenceRateFixingProto } = require(
  `${LM}/fintekkers/requests/valuation/product_inputs_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/valuation/product_inputs_pb.js");
export type ProductInput = InstanceType<typeof ProductInput>;
export type TipsInput = InstanceType<typeof TipsInput>;
export type InflationIndexInput = InstanceType<typeof InflationIndexInput>;
export type MonthlyIndexReadings = InstanceType<typeof MonthlyIndexReadings>;
export type MonthlyIndexReading = InstanceType<typeof MonthlyIndexReading>;
export type ReferenceRateFixingProto = InstanceType<typeof ReferenceRateFixingProto>;
export const { RequestOperationTypeProto } = require(
  `${LM}/fintekkers/requests/util/operation_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/operation_pb.js");
export type RequestOperationTypeProto = (typeof RequestOperationTypeProto)[keyof typeof RequestOperationTypeProto];
export const { SummaryProto } = require(
  `${LM}/fintekkers/requests/util/errors/summary_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb.js");
export type SummaryProto = InstanceType<typeof SummaryProto>;
export const { WarningProto, ErrorProto, ErrorCode } = require(
  `${LM}/fintekkers/requests/util/errors/error_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js");
export type WarningProto = InstanceType<typeof WarningProto>;
export type ErrorProto = InstanceType<typeof ErrorProto>;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];
export const { Message } = require(
  `${LM}/fintekkers/requests/util/errors/message_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/errors/message_pb.js");
export type Message = InstanceType<typeof Message>;
export const { PriceProto } = require(
  `${LM}/fintekkers/models/price/price_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js");
export type PriceProto = InstanceType<typeof PriceProto>;
export const { PriceSourceProto } = require(
  `${LM}/fintekkers/models/price/price_source_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_source_pb.js");
export type PriceSourceProto = (typeof PriceSourceProto)[keyof typeof PriceSourceProto];
export const { SecurityProto, TipsExtensionProto, BondDetailsProto, FrnExtensionProto, IndexDetailsProto } = require(
  `${LM}/fintekkers/models/security/security_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js");
export type SecurityProto = InstanceType<typeof SecurityProto>;
export type TipsExtensionProto = InstanceType<typeof TipsExtensionProto>;
export type BondDetailsProto = InstanceType<typeof BondDetailsProto>;
export type FrnExtensionProto = InstanceType<typeof FrnExtensionProto>;
export type IndexDetailsProto = InstanceType<typeof IndexDetailsProto>;
export const { IdentifierProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js");
export type IdentifierProto = InstanceType<typeof IdentifierProto>;
export const { IdentifierTypeProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js");
export type IdentifierTypeProto = (typeof IdentifierTypeProto)[keyof typeof IdentifierTypeProto];
export const { ProductTypeProto } = require(
  `${LM}/fintekkers/models/security/product_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js");
export type ProductTypeProto = (typeof ProductTypeProto)[keyof typeof ProductTypeProto];
export const { CouponTypeProto } = require(
  `${LM}/fintekkers/models/security/coupon_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/coupon_type_pb.js");
export type CouponTypeProto = (typeof CouponTypeProto)[keyof typeof CouponTypeProto];
export const { DayCountConventionProto } = require(
  `${LM}/fintekkers/models/security/day_count_convention_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/day_count_convention_pb.js");
export type DayCountConventionProto = (typeof DayCountConventionProto)[keyof typeof DayCountConventionProto];
export const { CouponFrequencyProto } = require(
  `${LM}/fintekkers/models/security/coupon_frequency_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/coupon_frequency_pb.js");
export type CouponFrequencyProto = (typeof CouponFrequencyProto)[keyof typeof CouponFrequencyProto];
export const { IndexTypeProto } = require(
  `${LM}/fintekkers/models/security/index/index_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/index/index_type_pb.js");
export type IndexTypeProto = (typeof IndexTypeProto)[keyof typeof IndexTypeProto];
export const { CashflowProto } = require(
  `${LM}/fintekkers/models/valuation/cashflow_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/valuation/cashflow_pb.js");
export type CashflowProto = InstanceType<typeof CashflowProto>;
export const { FieldProto } = require(
  `${LM}/fintekkers/models/position/field_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js");
export type FieldProto = (typeof FieldProto)[keyof typeof FieldProto];
export const { MeasureProto } = require(
  `${LM}/fintekkers/models/position/measure_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js");
export type MeasureProto = (typeof MeasureProto)[keyof typeof MeasureProto];
export const { PositionProto } = require(
  `${LM}/fintekkers/models/position/position_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js");
export type PositionProto = InstanceType<typeof PositionProto>;
export const { MeasureMapEntry, PositionFilterOperator } = require(
  `${LM}/fintekkers/models/position/position_util_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js");
export type MeasureMapEntry = InstanceType<typeof MeasureMapEntry>;
export type PositionFilterOperator = (typeof PositionFilterOperator)[keyof typeof PositionFilterOperator];
export const { PositionFilterProto } = require(
  `${LM}/fintekkers/models/position/position_filter_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_filter_pb.js");
export type PositionFilterProto = InstanceType<typeof PositionFilterProto>;
export const { DateRangeProto } = require(
  `${LM}/fintekkers/models/util/date_range_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/date_range_pb.js");
export type DateRangeProto = InstanceType<typeof DateRangeProto>;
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

// Wrappers, as ui-service uses them.
export const { ZonedDateTime } = require(
  `${LM}/wrappers/models/utils/datetime.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js");
export type ZonedDateTime = InstanceType<typeof ZonedDateTime>;
export const { PositionFilter } = require(
  `${LM}/wrappers/models/position/positionfilter.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/position/positionfilter.js");
export type PositionFilter = InstanceType<typeof PositionFilter>;
export const { UUID } = require(
  `${LM}/wrappers/models/utils/uuid.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/uuid.js");
export type UUID = InstanceType<typeof UUID>;
export const { Identifier } = require(
  `${LM}/wrappers/models/security/identifier.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/identifier.js");
export type Identifier = InstanceType<typeof Identifier>;
export const { stampOwn } = require(
  `${LM}/wrappers/util/object-types.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/util/object-types.js");
export const { decodeDecimal, encodeDecimal, isUnsetDecimal, parseDecimalString, toCanonicalString } = require(
  `${LM}/wrappers/models/utils/decimal.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/decimal.js");
export const { ValuationRequests } = require(
  `${LM}/wrappers/requests/valuation/ValuationRequests.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/requests/valuation/ValuationRequests.js");
export type ValuationRequests = InstanceType<typeof ValuationRequests>;
export const { armFor, checkProductInput, forSecurity, measuresForArm, requiredMarketData } = require(
  `${LM}/wrappers/models/security/product_inputs.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/product_inputs.js");
export const { SecurityService } = require(
  `${LM}/wrappers/services/security-service/SecurityService.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService.js");
export type SecurityService = InstanceType<typeof SecurityService>;
export const Security = (
  require(`${LM}/wrappers/models/security/security.js`) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/security.js")
).default;
export type Security = InstanceType<typeof Security>;
export const BondSecurity = (
  require(`${LM}/wrappers/models/security/BondSecurity.js`) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/BondSecurity.js")
).default;
export type BondSecurity = InstanceType<typeof BondSecurity>;
export const TIPSBond = (
  require(`${LM}/wrappers/models/security/TIPSBond.js`) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/TIPSBond.js")
).default;
export type TIPSBond = InstanceType<typeof TIPSBond>;
export const FloatingRateNote = (
  require(`${LM}/wrappers/models/security/FloatingRateNote.js`) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/FloatingRateNote.js")
).default;
export type FloatingRateNote = InstanceType<typeof FloatingRateNote>;
export type { MarketData } from "@fintekkers/ledger-models/node/wrappers/models/security/product_inputs.js";

/** A DecimalValueProto's exact decimal string; "" when unset. */
export function decimalString(
  proto: DecimalValueProto | null | undefined
): string | undefined {
  if (!proto) return undefined;
  if (isUnsetDecimal(proto)) return "";
  return toCanonicalString(decodeDecimal(proto));
}

/** A LocalTimestampProto's instant in ms; NaN when unset. */
export function timestampMillis(ts: LocalTimestampProto | undefined): number {
  const t = ts?.getTimestamp();
  return t ? t.getSeconds() * 1000 + Math.floor(t.getNanos() / 1e6) : NaN;
}

// The sigma-moves names for the instance types, used by mock-services/.
export type PriceProtoT = PriceProto;
export type SecurityProtoT = SecurityProto;
export type QueryPriceRequestProtoT = QueryPriceRequestProto;
export type QueryPriceResponseProtoT = QueryPriceResponseProto;
export type QuerySecurityRequestProtoT = QuerySecurityRequestProto;
export type QuerySecurityResponseProtoT = QuerySecurityResponseProto;
