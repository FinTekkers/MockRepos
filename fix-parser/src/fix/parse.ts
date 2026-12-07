/**
 * FIX tag=value parsing, BodyLength and CheckSum.
 *
 *  - Delimiter: SOH (\x01), as on the wire, or '|', the usual readable
 *    rendering in logs and docs. A message uses one or the other; it is
 *    detected from the input.
 *  - BodyLength (9) counts the bytes after the delimiter that ends the
 *    9= field, up to and including the delimiter before 10=.
 *  - CheckSum (10) is the sum of every byte before 10=, delimiters
 *    included, mod 256, written as three digits.
 *  - Both are always computed as if the delimiter were SOH. SOH and '|' are
 *    one byte each, so lengths are the same; the checksum differs, and a
 *    '|' rendering of a real message carries the SOH checksum. Bytes are
 *    UTF-8.
 *
 * Parsing only splits and measures. It throws FixParseError only when the
 * text cannot be read as tag=value fields at all; everything else (order,
 * required tags, values, the BodyLength and CheckSum results) is for
 * validate.ts to judge.
 *
 * Extend here: repeating groups (NoXXX counts) and raw data fields
 * (RawDataLength 95 / RawData 96, which may contain SOH), and '|'
 * inside a value in the '|' rendering (not supported: it splits the field).
 */
import { MSG_TYPES, tagName } from "./dictionary.js";

export const SOH = "\x01";
export type Delimiter = "SOH" | "|";

export interface Field {
  tag: number;
  value: string;
  /** From the dictionary; undefined for tags it does not know. */
  name?: string;
}

export interface ParsedMessage {
  delimiter: Delimiter;
  fields: Field[];
  /** True when the text ended with a delimiter, as FIX requires. */
  trailingDelimiter: boolean;
  beginString: string | null;
  msgType: string | null;
  msgTypeName: string | null;
  /** declared: the 9= value as an integer (null if absent or not digits); computed: null when 9 or 10 is missing. */
  bodyLength: { declared: number | null; computed: number | null };
  /** declared: the 10= text; computed: three digits, null when 10 is missing. */
  checksum: { declared: string | null; computed: string | null };
}

export class FixParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FixParseError";
  }
}

const bytes = (s: string) => Buffer.byteLength(s, "utf8");
const byteSum = (s: string) => {
  let sum = 0;
  for (const b of Buffer.from(s, "utf8")) sum += b;
  return sum;
};

export function detectDelimiter(text: string): Delimiter {
  if (text.includes(SOH)) return "SOH";
  if (text.includes("|")) return "|";
  throw new FixParseError("no field delimiter found: use SOH (\\x01) or '|'");
}

/** The fields as they would be on the wire: tag=value + SOH each. */
const wire = (f: Field) => `${f.tag}=${f.value}${SOH}`;

/** BodyLength over fields[from..to) (from = after 9, to = index of 10). */
export function bodyLengthOf(fields: Field[], from: number, to: number): number {
  let n = 0;
  for (let i = from; i < to; i++) n += bytes(wire(fields[i]));
  return n;
}

/** CheckSum of fields[0..to), three digits. */
export function checksumOf(fields: Field[], to: number): string {
  let sum = 0;
  for (let i = 0; i < to; i++) sum += byteSum(wire(fields[i]));
  return String(sum % 256).padStart(3, "0");
}

export function parseFix(input: unknown): ParsedMessage {
  if (typeof input !== "string" || input.trim() === "") {
    throw new FixParseError("message must be a non-empty string");
  }
  // Tolerate the line ending a pasted message usually brings.
  const text = input.replace(/\r?\n$/, "");
  const delimiter = detectDelimiter(text);
  const sep = delimiter === "SOH" ? SOH : "|";
  const tokens = text.split(sep);
  const trailingDelimiter = tokens[tokens.length - 1] === "";
  if (trailingDelimiter) tokens.pop();

  const fields: Field[] = tokens.map((token, i) => {
    const eq = token.indexOf("=");
    if (eq < 0) throw new FixParseError(`field ${i + 1} ("${token.slice(0, 20)}") has no '='`);
    const tagText = token.slice(0, eq);
    if (!/^[1-9]\d{0,8}$/.test(tagText)) {
      throw new FixParseError(`field ${i + 1}: tag "${tagText.slice(0, 20)}" is not a positive integer`);
    }
    const tag = Number(tagText);
    const name = tagName(tag);
    return name ? { tag, value: token.slice(eq + 1), name } : { tag, value: token.slice(eq + 1) };
  });

  const first = (tag: number) => fields.find((f) => f.tag === tag)?.value ?? null;
  const i9 = fields.findIndex((f) => f.tag === 9);
  const i10 = fields.findIndex((f) => f.tag === 10);
  const declaredLen = first(9);
  const msgType = first(35);

  return {
    delimiter,
    fields,
    trailingDelimiter,
    beginString: first(8),
    msgType,
    msgTypeName: msgType !== null ? (MSG_TYPES[msgType] ?? null) : null,
    bodyLength: {
      declared: declaredLen !== null && /^\d+$/.test(declaredLen) ? Number(declaredLen) : null,
      computed: i9 >= 0 && i10 > i9 ? bodyLengthOf(fields, i9 + 1, i10) : null,
    },
    checksum: {
      declared: first(10),
      computed: i10 >= 0 ? checksumOf(fields, i10) : null,
    },
  };
}

/**
 * Builds a well-formed message from header-less fields: puts 8 and 9 in
 * front, computes BodyLength and appends CheckSum. `body` starts with 35.
 * Used for the samples and the tests.
 */
export function buildFix(body: [number, string][], delimiter: Delimiter = "|", beginString = "FIX.4.4"): string {
  const fields: Field[] = [
    { tag: 8, value: beginString },
    { tag: 9, value: "0" },
    ...body.map(([tag, value]) => ({ tag, value })),
  ];
  fields[1].value = String(bodyLengthOf(fields, 2, fields.length));
  fields.push({ tag: 10, value: checksumOf(fields, fields.length) });
  const sep = delimiter === "SOH" ? SOH : "|";
  return fields.map((f) => `${f.tag}=${f.value}${sep}`).join("");
}
