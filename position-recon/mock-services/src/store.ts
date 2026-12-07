/**
 * The in-memory store: data/ read once at startup. No database. Each line's
 * `proto` (base64 of the binary PositionProto) is decoded with the
 * @fintekkers/ledger-models message classes; the line's other fields are a
 * readable summary and are not read here.
 *
 * data/index.json lists the recorded searches, one per portfolio and as-of
 * date: for each, the request the app sends (base64
 * QueryPositionRequestProto), the response header (QueryPositionResponseProto
 * with no positions and no echoed request) and the positions file, in
 * stream order. The trader book's positions are ledger-service's answer
 * unchanged; the custodian view's are derived by scripts/record.ts (see the
 * README's Data section).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FieldProto,
  IdentifierTypeProto,
  MeasureProto,
  Position,
  PositionProto,
  ProductTypeProto,
  QueryPositionRequestProto,
  QueryPositionResponseProto,
  decodeDecimal,
  isUnsetDecimal,
  toCanonicalString,
  type PositionProtoT,
  type QueryPositionRequestProtoT,
  type QueryPositionResponseProtoT,
} from "../../shared/ledger";

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");

/** One recorded Position.Search. */
export interface RecordedSearch {
  name: string;
  /** The request the app sends for this portfolio and date. */
  request: QueryPositionRequestProtoT;
  /** The service's response stamp: object type and version only. */
  header: QueryPositionResponseProtoT;
  /** Every position the stream returned, in order. */
  positions: PositionProtoT[];
  /** Positions per response message, as the stream chunked them. */
  chunks: number[];
}

export interface Store {
  searches: RecordedSearch[];
}

/** Each JSON line of `file`. */
export function readLines(file: string): Record<string, any>[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

export function readIndex(dir = DATA_DIR): Record<string, any> {
  return JSON.parse(readFileSync(join(dir, "index.json"), "utf8"));
}

export function loadStore(dir = DATA_DIR): Store {
  const index = readIndex(dir);
  const searches = Object.entries(index.searches as Record<string, any>).map(
    ([name, s]): RecordedSearch => ({
      name,
      request: QueryPositionRequestProto.deserializeBinary(bytes(s.request)),
      header: QueryPositionResponseProto.deserializeBinary(bytes(s.responseHeader)),
      positions: readLines(join(dir, s.file)).map((l) =>
        PositionProto.deserializeBinary(bytes(l.proto))
      ),
      chunks: s.chunks,
    })
  );
  return { searches };
}

/** An enum's name from its generated JS object (which has no reverse map). */
function enumName(names: object, value: number): string {
  const hit = Object.entries(names).find(([, v]) => v === value);
  return hit ? hit[0] : String(value);
}

/** "TRADE_DATE" → "tradeDate". */
const camel = (name: string) =>
  name.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

const ENUM_FIELDS: Record<number, object> = {
  [FieldProto.PRODUCT_TYPE]: ProductTypeProto,
};

/**
 * The readable summary written next to each position's `proto`: every
 * field and measure by name (camelCase), dates as ISO, identifiers as
 * "<TYPE> <value>", uuids in their usual text form, enums by name and
 * decimals as exact strings.
 * mock-services/test checks each data line's summary equals this of its
 * proto.
 */
export function positionSummary(proto: PositionProtoT): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of proto.getFieldsList()) {
    const key = camel(enumName(FieldProto, entry.getField()));
    let value: string;
    if (entry.getStringValue()) {
      value = entry.getStringValue();
    } else if (entry.getEnumValue() > 0) {
      value = enumName(ENUM_FIELDS[entry.getField()] ?? {}, entry.getEnumValue());
    } else if (entry.getFieldValuePacked()) {
      const v: any = Position.unpackField(entry);
      if (typeof v?.getYear === "function") {
        const pad = (n: number) => String(n).padStart(2, "0");
        value = `${v.getYear()}-${pad(v.getMonth())}-${pad(v.getDay())}`;
      } else if (typeof v?.getRawUuid_asU8 === "function") {
        const h = Buffer.from(v.getRawUuid_asU8()).toString("hex");
        value = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
      } else if (typeof v?.getIdentifierType === "function") {
        value = `${enumName(IdentifierTypeProto, v.getIdentifierType())} ${v.getIdentifierValue()}`;
      } else if (typeof v?.getValue === "function") {
        value = String(v.getValue());
      } else {
        value = String(v);
      }
    } else {
      value = "";
    }
    out[key] = value;
  }
  for (const entry of proto.getMeasuresList()) {
    const d = entry.getMeasureDecimalValue();
    out[camel(enumName(MeasureProto, entry.getMeasure()))] =
      !d ? "" : isUnsetDecimal(d) ? "" : toCanonicalString(decodeDecimal(d));
  }
  return out;
}
