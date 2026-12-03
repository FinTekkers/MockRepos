/**
 * The one place this project loads @fintekkers/ledger-models (pinned in
 * ../package.json): the generated google-protobuf message classes, the
 * grpc-js service definitions and clients, and the wrappers the live page
 * uses. The mock gRPC server (mock-services/), the recorder (scripts/) and
 * the web app's server load (web/src/lib/server/, web/src/lib/security.ts)
 * all import from here, so they always share one copy and one version of
 * the package.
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

// Generated service definitions and clients (grpc-js). The SecurityMetric
// definition is renamed SecurityMetricGrpcService here, because the wrapper
// class the page uses is also called SecurityMetricService.
const metricGrpc = require(
  `${LM}/fintekkers/services/security-metric-service/security_metric_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/security-metric-service/security_metric_service_grpc_pb.js");
export const SecurityMetricGrpcService = metricGrpc.SecurityMetricService;
export const SecurityMetricClient = metricGrpc.SecurityMetricClient;
export const { SecurityService, SecurityClient } = require(
  `${LM}/fintekkers/services/security-service/security_service_grpc_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js");

// Generated messages.
export const { QuerySecurityRequestProto } = require(
  `${LM}/fintekkers/requests/security/query_security_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js");
export const { QuerySecurityResponseProto } = require(
  `${LM}/fintekkers/requests/security/query_security_response_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_response_pb.js");
export const {
  SearchSecurityMetricRequestProto,
  SearchSecurityMetricResponseProto,
} = require(
  `${LM}/fintekkers/requests/security_metric/search_security_metric_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security_metric/search_security_metric_request_pb.js");
export const {
  GetLatestSecurityMetricRequestProto,
  GetLatestSecurityMetricResponseProto,
} = require(
  `${LM}/fintekkers/requests/security_metric/get_latest_security_metric_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security_metric/get_latest_security_metric_request_pb.js");
export const { CreateSecurityMetricRequestProto } = require(
  `${LM}/fintekkers/requests/security_metric/create_security_metric_request_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/requests/security_metric/create_security_metric_request_pb.js");
export const { SecurityMetricSeriesProto, SecurityMetricPointProto } = require(
  `${LM}/fintekkers/models/security/security_metric_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/security_metric_pb.js");
export const { SecurityMetricTypeProto } = require(
  `${LM}/fintekkers/models/security/security_metric_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/security_metric_type_pb.js");
export const { SecurityProto } = require(
  `${LM}/fintekkers/models/security/security_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js");
export const { IdentifierProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js");
export const { IdentifierTypeProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_type_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js");
export const { FieldProto } = require(
  `${LM}/fintekkers/models/position/field_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js");
export const { PositionFilterOperator } = require(
  `${LM}/fintekkers/models/position/position_util_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js");
export const { UUIDProto } = require(
  `${LM}/fintekkers/models/util/uuid_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js");
export const { LocalDateProto } = require(
  `${LM}/fintekkers/models/util/local_date_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js");
export const { LocalTimestampProto } = require(
  `${LM}/fintekkers/models/util/local_timestamp_pb.js`
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js");

// Wrappers, as ui-service uses them.
export const { SecurityMetricService } = require(
  `${LM}/wrappers/services/security-metric-service/SecurityMetricService.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/services/security-metric-service/SecurityMetricService.js");
export type { SecurityMetricFetcher } from "@fintekkers/ledger-models/node/wrappers/services/security-metric-service/SecurityMetricService.js";
export const { isoDate, toLocalDate, MetricPoint, pointToProto } = require(
  `${LM}/wrappers/models/security/security_metric.js`
) as typeof import("@fintekkers/ledger-models/node/wrappers/models/security/security_metric.js");
export type { MetricSeries } from "@fintekkers/ledger-models/node/wrappers/models/security/security_metric.js";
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

export type SecurityProtoT = InstanceType<typeof SecurityProto>;
export type QuerySecurityRequestProtoT = InstanceType<
  typeof QuerySecurityRequestProto
>;
export type QuerySecurityResponseProtoT = InstanceType<
  typeof QuerySecurityResponseProto
>;
export type SearchSecurityMetricRequestProtoT = InstanceType<
  typeof SearchSecurityMetricRequestProto
>;
export type SearchSecurityMetricResponseProtoT = InstanceType<
  typeof SearchSecurityMetricResponseProto
>;
export type GetLatestSecurityMetricRequestProtoT = InstanceType<
  typeof GetLatestSecurityMetricRequestProto
>;
export type GetLatestSecurityMetricResponseProtoT = InstanceType<
  typeof GetLatestSecurityMetricResponseProto
>;
export type SecurityMetricSeriesProtoT = InstanceType<
  typeof SecurityMetricSeriesProto
>;
export type SecurityMetricPointProtoT = InstanceType<
  typeof SecurityMetricPointProto
>;
export type LocalDateProtoT = InstanceType<typeof LocalDateProto>;
export type SecurityMetricType =
  (typeof SecurityMetricTypeProto)[keyof typeof SecurityMetricTypeProto];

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

/** A LocalDateProto as "yyyy-mm-dd". */
export function localDateIso(d: {
  getYear(): number;
  getMonth(): number;
  getDay(): number;
}): string {
  return `${String(d.getYear()).padStart(4, "0")}-${String(d.getMonth()).padStart(2, "0")}-${String(d.getDay()).padStart(2, "0")}`;
}

/** The SecurityMetricTypeProto name of `metric`, else its number. */
export function metricName(metric: number): string {
  return (
    Object.keys(SecurityMetricTypeProto).find(
      (k) => (SecurityMetricTypeProto as unknown as Record<string, number>)[k] === metric
    ) ?? String(metric)
  );
}

// The wrapper classes as types too, under their own names, as the page's
// code uses them (`uuid: UUID`, `service: SecurityMetricService`).
export type UUID = InstanceType<typeof UUID>;
export type SecurityMetricService = InstanceType<typeof SecurityMetricService>;
