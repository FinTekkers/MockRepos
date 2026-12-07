/**
 * MockRepos tips-breakeven: copied from fx-forwards (itself sigma-moves'),
 * plus LocalDateProto and ProductTypeProto for the maturity and product-type
 * security filters, and localDateString.
 *
 * The one place this project loads @fintekkers/ledger-models (pinned in
 * ../package.json): the generated google-protobuf message classes, the
 * grpc-js service definitions and clients, and the wrappers the live page
 * uses. The mock gRPC server (mock-services/), the recorder (scripts/) and
 * the web app's server load (web/src/lib/server/) all import from here, so
 * they always share one copy and one version of the package.
 *
 * Why require(): the package is CommonJS, and its generated *_pb.js files
 * export through goog.object.extend, which Node's ESM named-import
 * detection cannot see. createRequire works the same under tsx, vitest and
 * Vite SSR. Deep paths keep the package's index.js (which logs "Done") and
 * its unrelated services out of the process.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";

// Generated service definitions and clients (grpc-js).
export const { PriceService, PriceClient } = require(
  `${LM}/fintekkers/services/price-service/price_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js");
export const { SecurityService, SecurityClient } = require(
  `${LM}/fintekkers/services/security-service/security_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js");

// Generated messages.
export const { QueryPriceRequestProto } = require(
  `${LM}/fintekkers/requests/price/query_price_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js");
export const { QueryPriceResponseProto } = require(
  `${LM}/fintekkers/requests/price/query_price_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_response_pb.js");
export const { QuerySecurityRequestProto } = require(
  `${LM}/fintekkers/requests/security/query_security_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js");
export const { QuerySecurityResponseProto } = require(
  `${LM}/fintekkers/requests/security/query_security_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_response_pb.js");
export const { PriceProto } = require(
  `${LM}/fintekkers/models/price/price_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js");
export const { PriceSourceProto } = require(
  `${LM}/fintekkers/models/price/price_source_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_source_pb.js");
export const { SecurityProto } = require(
  `${LM}/fintekkers/models/security/security_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js");
export const { IdentifierProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js");
export const { IdentifierTypeProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js");
export const { DateRangeProto } = require(
  `${LM}/fintekkers/models/util/date_range_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/date_range_pb.js");
export const { FieldProto } = require(
  `${LM}/fintekkers/models/position/field_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js");
export const { PositionFilterOperator } = require(
  `${LM}/fintekkers/models/position/position_util_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js");
export const { SummaryProto } = require(
  `${LM}/fintekkers/requests/util/errors/summary_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb.js");
export const { WarningProto, ErrorCode } = require(
  `${LM}/fintekkers/requests/util/errors/error_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js");
export const { Message } = require(
  `${LM}/fintekkers/requests/util/errors/message_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/errors/message_pb.js");

export const { UUIDProto } = require(
  `${LM}/fintekkers/models/util/uuid_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js");
export const { LocalTimestampProto } = require(
  `${LM}/fintekkers/models/util/local_timestamp_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js");
export const { LocalDateProto } = require(
  `${LM}/fintekkers/models/util/local_date_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js");
export const { ProductTypeProto } = require(
  `${LM}/fintekkers/models/security/product_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js");
export const { PriceHorizonProto, PriceFrequencyProto } = require(
  `${LM}/fintekkers/requests/price/query_price_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js");

// Wrappers, as ui-service uses them.
export const { ZonedDateTime } = require(
  `${LM}/wrappers/models/utils/datetime.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js");
export const { PositionFilter } = require(
  `${LM}/wrappers/models/position/positionfilter.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/position/positionfilter.js");
export const { UUID } = require(
  `${LM}/wrappers/models/utils/uuid.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/uuid.js");
export const { Identifier } = require(
  `${LM}/wrappers/models/security/identifier.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/identifier.js");
export const { stampOwn } = require(
  `${LM}/wrappers/util/object-types.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/util/object-types.js");
export const { decodeDecimal, isUnsetDecimal, toCanonicalString } = require(
  `${LM}/wrappers/models/utils/decimal.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/decimal.js");
export const { unpack } = require(
  `${LM}/wrappers/models/utils/serialization.util.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/serialization.util.js");

export type PriceProtoT = InstanceType<typeof PriceProto>;
export type SecurityProtoT = InstanceType<typeof SecurityProto>;
export type QueryPriceRequestProtoT = InstanceType<typeof QueryPriceRequestProto>;
export type QueryPriceResponseProtoT = InstanceType<typeof QueryPriceResponseProto>;
export type QuerySecurityRequestProtoT = InstanceType<
  typeof QuerySecurityRequestProto
>;
export type QuerySecurityResponseProtoT = InstanceType<
  typeof QuerySecurityResponseProto
>;

/** A DecimalValueProto's exact decimal string; "" when unset. */
export function decimalString(
  proto: Parameters<typeof decodeDecimal>[0] | undefined
): string | undefined {
  if (!proto) return undefined;
  if (isUnsetDecimal(proto)) return "";
  return toCanonicalString(decodeDecimal(proto));
}

/** A LocalTimestampProto's instant in ms; NaN when unset. */
export function timestampMillis(
  ts: { getTimestamp(): { getSeconds(): number; getNanos(): number } | undefined } | undefined
): number {
  const t = ts?.getTimestamp();
  return t ? t.getSeconds() * 1000 + Math.floor(t.getNanos() / 1e6) : NaN;
}

export type PositionFilterProtoT = ReturnType<
  InstanceType<typeof PositionFilter>["toProto"]
>;

/** A LocalDateProto as "YYYY-MM-DD"; undefined when unset. */
export function localDateString(
  d: { getYear(): number; getMonth(): number; getDay(): number } | undefined
): string | undefined {
  if (!d || !d.getYear()) return undefined;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getYear()}-${pad(d.getMonth())}-${pad(d.getDay())}`;
}
