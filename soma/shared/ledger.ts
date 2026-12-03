/**
 * The one place this project loads @fintekkers/ledger-models (pinned in
 * ../package.json): the generated google-protobuf message classes, the
 * grpc-js service definition and client, and the wrappers the live page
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

// Generated service definition and client (grpc-js): ledger-service's
// Position service.
export const { PositionService, PositionClient } = require(
  `${LM}/fintekkers/services/position-service/position_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js");

// Generated messages and enums.
export const { QueryPositionRequestProto } = require(
  `${LM}/fintekkers/requests/position/query_position_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb.js");
export const { QueryPositionResponseProto } = require(
  `${LM}/fintekkers/requests/position/query_position_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb.js");
export const { PositionProto, PositionTypeProto, PositionViewProto } = require(
  `${LM}/fintekkers/models/position/position_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js");
export const { FieldProto } = require(
  `${LM}/fintekkers/models/position/field_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js");
export const { MeasureProto } = require(
  `${LM}/fintekkers/models/position/measure_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js");
export const { PositionFilterOperator, FieldMapEntry, MeasureMapEntry } =
  require(
    `${LM}/fintekkers/models/position/position_util_pb.js`
  ) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js");
export const { ProductTypeProto } = require(
  `${LM}/fintekkers/models/security/product_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js");
export const { TransactionTypeProto } = require(
  `${LM}/fintekkers/models/transaction/transaction_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js");
export const { IdentifierProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js");
export const { IdentifierTypeProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js");
export const { LocalDateProto } = require(
  `${LM}/fintekkers/models/util/local_date_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js");
export const { LocalTimestampProto } = require(
  `${LM}/fintekkers/models/util/local_timestamp_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js");
export const { SummaryProto } = require(
  `${LM}/fintekkers/requests/util/errors/summary_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb.js");

// Wrappers, as ui-service uses them.
export const { Position } = require(
  `${LM}/wrappers/models/position/position.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/position/position.js");
export const { PositionFilter } = require(
  `${LM}/wrappers/models/position/positionfilter.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/position/positionfilter.js");
export const { Identifier } = require(
  `${LM}/wrappers/models/security/identifier.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/identifier.js");
export const { ZonedDateTime } = require(
  `${LM}/wrappers/models/utils/datetime.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js");
export const { QueryPositionRequest } = require(
  `${LM}/wrappers/requests/position/QueryPositionRequest.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest.js");
export const { pack, unpack } = require(
  `${LM}/wrappers/models/utils/serialization.util.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/serialization.util.js");
export const {
  decodeDecimal,
  encodeDecimal,
  isUnsetDecimal,
  parseDecimalString,
  toCanonicalString,
} = require(
  `${LM}/wrappers/models/utils/decimal.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/utils/decimal.js");

export type PositionT = InstanceType<typeof Position>;
// Same-name type aliases, so code copied from ui-service can keep writing
// `Position[]` / `: PositionProto` as it did with the package's classes.
export type Position = PositionT;
export type PositionProto = InstanceType<typeof PositionProto>;
export type QueryPositionRequestProto = InstanceType<typeof QueryPositionRequestProto>;
export type FieldMapEntry = InstanceType<typeof FieldMapEntry>;
export type MeasureMapEntry = InstanceType<typeof MeasureMapEntry>;
export type PositionProtoT = InstanceType<typeof PositionProto>;
export type FieldMapEntryT = InstanceType<typeof FieldMapEntry>;
export type LocalDateProtoT = InstanceType<typeof LocalDateProto>;
export type IdentifierProtoT = InstanceType<typeof IdentifierProto>;
export type QueryPositionRequestProtoT = InstanceType<
  typeof QueryPositionRequestProto
>;
export type QueryPositionResponseProtoT = InstanceType<
  typeof QueryPositionResponseProto
>;
export type QueryPositionRequestT = InstanceType<typeof QueryPositionRequest>;
export type DecimalValueProtoT = Parameters<typeof decodeDecimal>[0];
