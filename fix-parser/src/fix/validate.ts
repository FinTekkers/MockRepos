/**
 * FIX 4.4 validation of a parsed message: framing, BodyLength, CheckSum,
 * required tags (header + per MsgType), conditionally required tags, field
 * formats and the enumerations in dictionary.ts.
 *
 * Every problem is reported (not just the first), as an Issue with a code,
 * the tag when there is one, and a message. `valid` is true when there are
 * no errors; warnings (unknown tags, an unknown enum we do not check) do not
 * make a message invalid.
 *
 * Extend here: session-level checks (MsgSeqNum gaps, CompIDs, SendingTime
 * accuracy), repeating groups, a full dictionary's tag-per-message lists
 * (to flag tags not allowed in a message), and more conditional rules.
 */
import {
  BEGIN_STRING,
  ENUMS,
  MSG_TYPES,
  REQUIRED_BODY,
  REQUIRED_HEADER,
  SUPPORTED_MSG_TYPES,
  TAGS,
  tagName,
} from "./dictionary.js";
import type { ParsedMessage } from "./parse.js";

export type IssueCode =
  | "BEGIN_STRING"
  | "BODY_LENGTH"
  | "CHECKSUM"
  | "FIELD_ORDER"
  | "TRAILING_DELIMITER"
  | "UNSUPPORTED_MSG_TYPE"
  | "MISSING_TAG"
  | "CONDITIONAL_TAG"
  | "DUPLICATE_TAG"
  | "EMPTY_VALUE"
  | "BAD_FORMAT"
  | "BAD_ENUM"
  | "UNKNOWN_TAG";

export interface Issue {
  code: IssueCode;
  tag?: number;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  msgType: string | null;
  msgTypeName: string | null;
  errors: Issue[];
  warnings: Issue[];
}

const label = (tag: number) => `${tagName(tag) ?? "tag"}(${tag})`;

const isDate = (y: number, m: number, d: number) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

/** null when `value` is a valid instance of `type`, else what is wrong. */
export function checkFormat(type: string, value: string): string | null {
  switch (type) {
    case "int":
      return /^-?\d+$/.test(value) ? null : "must be an integer";
    case "seqnum":
    case "length":
      return /^\d+$/.test(value) && Number(value) > 0 ? null : "must be a positive integer";
    case "qty":
      return /^\d+(\.\d+)?$/.test(value) ? null : "must be a non-negative decimal quantity";
    case "price":
    case "amt":
      return /^-?\d+(\.\d+)?$/.test(value) ? null : "must be a decimal number";
    case "currency":
      return /^[A-Z]{3}$/.test(value) ? null : "must be a 3-letter ISO 4217 code";
    case "char":
      return value.length === 1 ? null : "must be a single character";
    case "date": {
      const m = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
      return m && isDate(+m[1], +m[2], +m[3]) ? null : "must be a date YYYYMMDD";
    }
    case "utc": {
      const m = /^(\d{4})(\d{2})(\d{2})-(\d{2}):(\d{2}):(\d{2})(\.\d{3})?$/.exec(value);
      const ok = m && isDate(+m[1], +m[2], +m[3]) && +m[4] < 24 && +m[5] < 60 && +m[6] <= 60;
      return ok ? null : "must be a UTC timestamp YYYYMMDD-HH:MM:SS[.sss]";
    }
    default:
      return null;
  }
}

/** Conditionally required tags, per message type. */
function conditionalRules(msgType: string, get: (tag: number) => string | undefined): Issue[] {
  const out: Issue[] = [];
  const need = (tag: number, why: string) => {
    if (get(tag) === undefined) out.push({ code: "CONDITIONAL_TAG", tag, message: `${label(tag)} is required ${why}` });
  };
  const orderQty = () => {
    if (get(38) === undefined && get(152) === undefined) {
      out.push({ code: "CONDITIONAL_TAG", tag: 38, message: "OrderQty(38) or CashOrderQty(152) is required" });
    }
  };
  if (msgType === "D") {
    orderQty();
    const ordType = get(40);
    if (ordType === "2" || ordType === "4") need(44, `when OrdType(40) is ${ordType} (${ENUMS[40][ordType]})`);
    if (ordType === "3" || ordType === "4") need(99, `when OrdType(40) is ${ordType} (${ENUMS[40][ordType]})`);
    if (ordType === "1" && get(44) !== undefined) {
      out.push({
        code: "CONDITIONAL_TAG",
        tag: 44,
        message: "Price(44) must not be sent on a market order (OrdType 1)",
      });
    }
  }
  if (msgType === "8" && get(150) === "F") {
    need(32, "when ExecType(150) is F (Trade)");
    need(31, "when ExecType(150) is F (Trade)");
  }
  if (msgType === "F") orderQty();
  return out;
}

export function validate(msg: ParsedMessage): ValidationResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const { fields } = msg;
  const tagAt = (i: number) => fields[i]?.tag;

  // Framing: 8, 9, 35 first, in that order; 10 last; a trailing delimiter.
  if (tagAt(0) !== 8) errors.push({ code: "FIELD_ORDER", tag: 8, message: "BeginString(8) must be the first field" });
  if (tagAt(1) !== 9) errors.push({ code: "FIELD_ORDER", tag: 9, message: "BodyLength(9) must be the second field" });
  if (tagAt(2) !== 35) errors.push({ code: "FIELD_ORDER", tag: 35, message: "MsgType(35) must be the third field" });
  if (tagAt(fields.length - 1) !== 10) {
    errors.push({ code: "FIELD_ORDER", tag: 10, message: "CheckSum(10) must be the last field" });
  }
  if (!msg.trailingDelimiter) {
    errors.push({ code: "TRAILING_DELIMITER", message: "the message must end with a delimiter after CheckSum(10)" });
  }
  if (msg.beginString !== null && msg.beginString !== BEGIN_STRING) {
    errors.push({
      code: "BEGIN_STRING",
      tag: 8,
      message: `BeginString(8) is ${msg.beginString}; this validator checks ${BEGIN_STRING} only`,
    });
  }

  // BodyLength and CheckSum.
  const bl = msg.bodyLength;
  if (bl.declared === null && fields.some((f) => f.tag === 9)) {
    errors.push({ code: "BODY_LENGTH", tag: 9, message: "BodyLength(9) must be a non-negative integer" });
  } else if (bl.declared !== null && bl.computed !== null && bl.declared !== bl.computed) {
    errors.push({
      code: "BODY_LENGTH",
      tag: 9,
      message: `BodyLength(9) is ${bl.declared} but the body is ${bl.computed} bytes`,
    });
  }
  const cs = msg.checksum;
  if (cs.declared !== null && !/^\d{3}$/.test(cs.declared)) {
    errors.push({ code: "CHECKSUM", tag: 10, message: "CheckSum(10) must be exactly three digits" });
  } else if (cs.declared !== null && cs.declared !== cs.computed) {
    errors.push({
      code: "CHECKSUM",
      tag: 10,
      message: `CheckSum(10) is ${cs.declared} but the bytes sum to ${cs.computed}`,
    });
  }

  // Duplicates, empty values, formats, enums, unknown tags.
  const seen = new Map<number, string>();
  for (const f of fields) {
    if (seen.has(f.tag)) {
      errors.push({
        code: "DUPLICATE_TAG",
        tag: f.tag,
        message: `${label(f.tag)} appears more than once (repeating groups are not supported)`,
      });
      continue;
    }
    seen.set(f.tag, f.value);
    if (f.value === "") {
      errors.push({ code: "EMPTY_VALUE", tag: f.tag, message: `${label(f.tag)} has an empty value` });
      continue;
    }
    const info = TAGS[f.tag];
    if (!info) {
      warnings.push({
        code: "UNKNOWN_TAG",
        tag: f.tag,
        message: `tag ${f.tag} is not in this starter's dictionary; not checked`,
      });
      continue;
    }
    if (f.tag === 9 || f.tag === 10) continue; // checked above
    const bad = checkFormat(info.type, f.value);
    if (bad) {
      errors.push({ code: "BAD_FORMAT", tag: f.tag, message: `${label(f.tag)} "${f.value}" ${bad}` });
      continue;
    }
    const allowed = ENUMS[f.tag];
    if (allowed && !(f.value in allowed)) {
      errors.push({ code: "BAD_ENUM", tag: f.tag, message: `${label(f.tag)} "${f.value}" is not a valid value` });
    }
  }
  const get = (tag: number) => seen.get(tag);

  // Required tags.
  for (const tag of [8, 9, 35, ...REQUIRED_HEADER, 10]) {
    if (!seen.has(tag))
      errors.push({ code: "MISSING_TAG", tag, message: `${label(tag)} is required in the header/trailer` });
  }
  const msgType = msg.msgType;
  if (msgType !== null) {
    if (!(SUPPORTED_MSG_TYPES as readonly string[]).includes(msgType)) {
      errors.push({
        code: "UNSUPPORTED_MSG_TYPE",
        tag: 35,
        message: `MsgType(35) ${msgType}${MSG_TYPES[msgType] ? ` (${MSG_TYPES[msgType]})` : ""} is not one this starter validates (D, 8, F)`,
      });
    } else {
      for (const tag of REQUIRED_BODY[msgType]) {
        if (!seen.has(tag)) {
          errors.push({ code: "MISSING_TAG", tag, message: `${label(tag)} is required in ${MSG_TYPES[msgType]}` });
        }
      }
      errors.push(...conditionalRules(msgType, get));
    }
  }

  return { valid: errors.length === 0, msgType, msgTypeName: msg.msgTypeName, errors, warnings };
}
