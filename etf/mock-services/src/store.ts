/**
 * The in-memory store: data/ read once at startup. No database. Each line's
 * `proto` (base64 of the binary message, as the live service returned it)
 * is decoded with the @fintekkers/ledger-models message classes; the
 * line's other fields are a readable summary and are not read here.
 *
 * - data/securities.jsonl: SecurityProto, one per line.
 * - data/metrics/<TICKER>.jsonl: SearchSecurityMetricResponseProto, one
 *   streamed message per line, as SecurityMetric.Search returned it for the
 *   fund's whole stored history of each metric. Their points are joined
 *   into one ascending series per (security, metric), which is what the
 *   price service's store holds (current values only).
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  SearchSecurityMetricResponseProto,
  SecurityProto,
  localDateIso,
  type SecurityMetricPointProtoT,
  type SecurityProtoT,
} from "../../shared/ledger";

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "data");

/** One stored point: its ISO date and the point exactly as recorded. */
export interface StoredPoint {
  date: string;
  proto: SecurityMetricPointProtoT;
}

export interface Store {
  /** Every recorded SecurityProto, in recorded order. */
  securities: SecurityProtoT[];
  /** Points by seriesKey(security, metric), ascending by date, one per date. */
  series: Map<string, StoredPoint[]>;
}

/** The series key: the security's raw UUID (base64) and the metric number. */
export const seriesKey = (uuidB64: string, metric: number) =>
  `${uuidB64}|${metric}`;

/** Each JSON line of `file`. */
export function readLines(file: string): Record<string, any>[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
}

const bytes = (b64: string) => new Uint8Array(Buffer.from(b64, "base64"));

/** Joins Search messages into series; a repeated or out-of-order date throws. */
export function seriesFrom(
  messages: InstanceType<typeof SearchSecurityMetricResponseProto>[]
): Map<string, StoredPoint[]> {
  const series = new Map<string, StoredPoint[]>();
  for (const m of messages) {
    const s = m.getSeries();
    if (!s) continue;
    const key = seriesKey(s.getSecurityId()?.getRawUuid_asB64() ?? "", s.getMetric());
    const points = series.get(key) ?? [];
    for (const p of s.getPointsList()) {
      const d = p.getObservationDate();
      if (!d) throw new Error(`data: a ${key} point has no observation_date`);
      const date = localDateIso(d);
      const last = points[points.length - 1];
      if (last && date <= last.date) {
        throw new Error(`data: ${key} has ${date} after ${last.date}`);
      }
      points.push({ date, proto: p });
    }
    series.set(key, points);
  }
  return series;
}

export function loadStore(dir = DATA_DIR): Store {
  const securities = readLines(join(dir, "securities.jsonl")).map((l) =>
    SecurityProto.deserializeBinary(bytes(l.proto))
  );
  const messages = [];
  for (const file of readdirSync(join(dir, "metrics")).sort()) {
    if (!file.endsWith(".jsonl")) continue;
    for (const l of readLines(join(dir, "metrics", file))) {
      messages.push(SearchSecurityMetricResponseProto.deserializeBinary(bytes(l.proto)));
    }
  }
  return { securities, series: seriesFrom(messages) };
}
