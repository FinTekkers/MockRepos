/**
 * DecimalValueProto in and out of the service (US-212), over the
 * ledger-models LM-306 codec: the compact form (unscaled bytes + scale) is
 * the only form (LM-318). Values stay decimal strings, with their scale, end
 * to end: no Number on this path.
 *
 * MockRepos: ui-service's src/lib/decimal.ts; the codec comes through
 * shared/ledger.ts instead of a deep package import. Otherwise unchanged.
 */
import {
  decodeDecimal,
  encodeDecimal,
  isUnsetDecimal,
  parseDecimalString,
  toCanonicalString,
  type DecimalValueProtoT as DecimalValueProto,
} from "../../../shared/ledger";

/** `"1.50"` becomes unscaled 150, scale 2. */
export function toDecimalProto(value: string): DecimalValueProto {
  return encodeDecimal(parseDecimalString(value));
}

/**
 * The exact decimal string, trailing zeros kept, or `undefined` when there
 * is no proto. An unset proto reads as `""`.
 */
export function fromDecimalProto(
  proto: DecimalValueProto | null | undefined
): string | undefined {
  if (!proto) return undefined;
  if (isUnsetDecimal(proto)) return "";
  return toCanonicalString(decodeDecimal(proto));
}
