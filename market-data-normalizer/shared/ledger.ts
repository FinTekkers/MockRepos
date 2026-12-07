/**
 * The one place this project loads @fintekkers/ledger-models (pinned in
 * ../package.json, 1.1.77 as in the other folders). Used to build the
 * normalised PriceProto (src/normalize/price.ts): the generated
 * google-protobuf messages and enums, Timestamp (from the google-protobuf
 * copy the package itself uses), and the DecimalValueProto codec from the
 * decimal wrapper (exact: unscaled bytes + scale, no floats).
 *
 * Adapted from fix-parser/shared/ledger.ts: the Transaction messages are
 * replaced by the Price, Security, UUID and timestamp ones.
 *
 * Why require(): the package is CommonJS and its generated *_pb.js files
 * export through goog.object.extend, which ESM named imports cannot see.
 * Deep paths keep the package's index.js (which logs "Done" and loads the
 * gRPC services) out of the process. Same pattern as sigma-moves.
 *
 * Types: the generated messages have only .d.ts files, so `typeof import`
 * is safe for them. The wrappers ship .ts sources next to their .d.ts, which
 * tsc would then type-check, so the decimal codec's types are written out
 * here (as fix-parser does).
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";

export const { PriceProto } = require(
  `${LM}/fintekkers/models/price/price_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js");
export const { PriceTypeProto } = require(
  `${LM}/fintekkers/models/price/price_type_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_type_pb.js");
export const { PriceSourceProto } = require(
  `${LM}/fintekkers/models/price/price_source_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_source_pb.js");
export const { PriceKindProto } = require(
  `${LM}/fintekkers/models/price/price_kind_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/price/price_kind_pb.js");
export const { SecurityProto } = require(
  `${LM}/fintekkers/models/security/security_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js");
export const { IdentifierProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js");
export const { IdentifierTypeProto } = require(
  `${LM}/fintekkers/models/security/identifier/identifier_type_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js");
export const { UUIDProto } = require(
  `${LM}/fintekkers/models/util/uuid_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js");
export const { LocalTimestampProto } = require(
  `${LM}/fintekkers/models/util/local_timestamp_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js");
export const { ObjectTypeProto } = require(
  `${LM}/fintekkers/models/util/object_type_pb.js`,
) as typeof import("@fintekkers/ledger-models/node/fintekkers/models/util/object_type_pb.js");

/** google.protobuf.Timestamp, from the google-protobuf the package resolves. */
const lmRequire = createRequire(require.resolve(`${LM}/fintekkers/models/util/local_timestamp_pb.js`));
export const { Timestamp } = lmRequire("google-protobuf/google/protobuf/timestamp_pb.js") as {
  Timestamp: new () => {
    setSeconds(v: number): unknown;
    setNanos(v: number): unknown;
    getSeconds(): number;
    getNanos(): number;
  };
};

export type PriceMsg = InstanceType<typeof PriceProto>;
export type DecimalValueMsg = ReturnType<PriceMsg["getPrice"]> & object;

/** An exact decimal: unscaled x 10^-scale (wrappers/models/utils/decimal). */
export interface CompactDecimal {
  unscaled: bigint;
  scale: number;
}

/** The DecimalValueProto codec from the decimal wrapper (LM-306). */
export const { parseDecimalString, toCanonicalString, encodeDecimal, decodeDecimal } = require(
  `${LM}/wrappers/models/utils/decimal.js`,
) as {
  /** "100.05" -> { unscaled: 10005n, scale: 2 }; throws ModelValidationError on anything else. */
  parseDecimalString(s: string): CompactDecimal;
  /** Plain notation keeping trailing zeros. */
  toCanonicalString(v: CompactDecimal): string;
  encodeDecimal(v: CompactDecimal): DecimalValueMsg;
  decodeDecimal(p: DecimalValueMsg): CompactDecimal;
};
