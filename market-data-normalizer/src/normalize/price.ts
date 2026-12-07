/**
 * Parsed quotes -> FinTekkers PriceProto (ledger-models 1.1.77).
 *
 * Every row ends up in the result, in file order, as one of:
 *   normalized  mapped to a security: a PriceProto (base64), decoded back
 *               into a readable summary, plus any flags
 *   unmapped    parsed, but its identifier is not in data/identifiers.json
 *               (or has a bad check digit): the values and the reason are
 *               reported, no PriceProto is built
 *   rejected    could not be parsed (the parser's reason)
 * Nothing is dropped silently, and nothing is invented:
 *
 *   bid / ask      -> bid / ask, exactly as sent; one side may be missing
 *   mid            -> price (only a vendor's mid: never computed from bid/ask)
 *   close          -> price, price_kind CLOSE, price_source MARKET
 *   last           -> price, price_kind INTRADAY, price_source TRADE (only
 *                     when there is no close)
 *   bid/ask, mid   -> price_source QUOTE, price_kind CLOSE (end-of-day files)
 *   quote time     -> as_of, in UTC (time_zone "UTC"); the vendor's local
 *                     time and zone are in the summary
 *   identifier     -> security.identifiers (every identifier the map knows
 *                     for the security) and security.uuid when known
 *   price_type     -> PERCENTAGE (bonds, percent of par) or ABSOLUTE, from
 *                     the identifier map
 *
 * Flags: "stale" when the quote is more than maxAgeHours older than the
 * as-of (the request's asOf, else the file's own); "afterAsOf" when it is
 * later than the as-of. A flagged row is still normalised.
 *
 * Extend here: write the PriceProtos with PriceService.CreateOrUpdate, a
 * per-asset-class max age (FX moves 24 hours a day, a bond price is good
 * until the next close), and reject rather than flag when stale.
 */
import {
  IdentifierProto,
  IdentifierTypeProto,
  LocalTimestampProto,
  ObjectTypeProto,
  PriceKindProto,
  PriceProto,
  PriceSourceProto,
  PriceTypeProto,
  SecurityProto,
  Timestamp,
  UUIDProto,
  decodeDecimal,
  encodeDecimal,
  parseDecimalString,
  toCanonicalString,
  type PriceMsg,
} from "../../shared/ledger.js";
import type { Lookup, IdType, SecurityRef } from "./identifiers.js";
import { hoursBetween } from "./time.js";
import type { ParsedFile, Quote, UnusedField } from "./types.js";

export interface Flag {
  code: "stale" | "afterAsOf";
  message: string;
}

export interface PriceSummary {
  objectType: string;
  security: { uuid: string | null; identifiers: { type: string; value: string }[] };
  asOf: { timestamp: string; timeZone: string };
  price: string | null;
  bid: string | null;
  ask: string | null;
  priceType: string;
  priceSource: string;
  priceKind: string;
}

export type ResultRow =
  | {
      line: number;
      status: "normalized";
      identifier: { type: IdType; value: string };
      security: { name: string; fintekkersUuid: string | null };
      sourceTime: { local: string; zone: string };
      price: PriceSummary;
      /** PriceProto.serializeBinary(), base64. */
      proto: string;
      flags: Flag[];
      /** Values converted on the way in (32nds, JSON numbers): as sent and as stored. */
      converted: { field: string; sent: string; stored: string }[];
      unused: UnusedField[];
      notSet: { field: string; reason: string }[];
    }
  | {
      line: number;
      status: "unmapped";
      identifier: { type: IdType; value: string };
      reason: string;
      values: { bid?: string; ask?: string; price?: string; priceField?: string; timeUtc: string };
      raw: string;
    }
  | { line: number; status: "rejected"; error: string; raw: string };

export interface NormalizeResult {
  format: string;
  synthetic: boolean;
  asOf: string | null;
  asOfFrom: "request" | "file" | "none";
  maxAgeHours: number;
  summary: { rows: number; normalized: number; unmapped: number; rejected: number; stale: number };
  problems: string[];
  rows: ResultRow[];
}

export interface NormalizeOptions {
  /** Overrides the file's as-of (ISO instant). */
  asOf?: string;
  maxAgeHours?: number;
}

export const DEFAULT_MAX_AGE_HOURS = 24;

const enumName = (e: Record<string, string | number>, v: number) => Object.keys(e).find((k) => e[k] === v) ?? String(v);
const decimal = (s: string) => encodeDecimal(parseDecimalString(s));
const ID_TYPE: Record<IdType, number> = {
  CUSIP: IdentifierTypeProto.CUSIP,
  ISIN: IdentifierTypeProto.ISIN,
  TICKER: IdentifierTypeProto.EXCH_TICKER,
};

function uuidProto(uuid: string) {
  const hex = uuid.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error(`bad uuid ${uuid} in data/identifiers.json`);
  return new UUIDProto().setRawUuid(Uint8Array.from(Buffer.from(hex, "hex")));
}

function uuidString(bytes: Uint8Array): string {
  const h = Buffer.from(bytes).toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function utcTimestamp(iso: string) {
  const ms = Date.parse(iso);
  const ts = new Timestamp();
  ts.setSeconds(Math.floor(ms / 1000));
  ts.setNanos((ms % 1000) * 1e6);
  return new LocalTimestampProto()
    .setTimestamp(ts as unknown as Parameters<InstanceType<typeof LocalTimestampProto>["setTimestamp"]>[0])
    .setTimeZone("UTC");
}

function securityProto(ref: SecurityRef) {
  const ids: [number, string | null][] = [
    [IdentifierTypeProto.CUSIP, ref.cusip],
    [IdentifierTypeProto.ISIN, ref.isin],
    [IdentifierTypeProto.EXCH_TICKER, ref.ticker],
  ];
  const sec = new SecurityProto().setObjectType(ObjectTypeProto.OBJECT_TYPE_SECURITY).setIdentifiersList(
    ids
      .filter(([, v]) => v)
      .map(([t, v]) =>
        new IdentifierProto().setObjectType(ObjectTypeProto.OBJECT_TYPE_IDENTIFIER).setIdentifierType(t).setIdentifierValue(v!),
      ),
  );
  if (ref.fintekkersUuid) sec.setUuid(uuidProto(ref.fintekkersUuid));
  return sec;
}

/** One mapped quote as a PriceProto, and the fields deliberately left unset. */
export function buildPrice(q: Quote, ref: SecurityRef): { proto: PriceMsg; notSet: { field: string; reason: string }[] } {
  const p = new PriceProto()
    .setObjectType(ObjectTypeProto.OBJECT_TYPE_PRICE)
    .setSecurity(securityProto(ref))
    .setAsOf(utcTimestamp(q.timeUtc))
    .setPriceType(ref.priceType === "PERCENTAGE" ? PriceTypeProto.PERCENTAGE : PriceTypeProto.ABSOLUTE);
  const notSet = [
    { field: "uuid", reason: "assigned when the price is stored" },
    { field: "version, valid_from, valid_to", reason: "set by the price service" },
  ];
  if (q.bid !== undefined) p.setBid(decimal(q.bid));
  else notSet.push({ field: "bid", reason: q.ask !== undefined ? "one-sided quote: no bid sent" : "this format sends no bid" });
  if (q.ask !== undefined) p.setAsk(decimal(q.ask));
  else notSet.push({ field: "ask", reason: q.bid !== undefined ? "one-sided quote: no ask sent" : "this format sends no ask" });
  if (q.price) {
    p.setPrice(decimal(q.price.value));
    const kind = q.price.field === "last" ? PriceKindProto.INTRADAY : PriceKindProto.CLOSE;
    const source = q.price.field === "mid" ? PriceSourceProto.QUOTE : q.price.field === "close" ? PriceSourceProto.MARKET : PriceSourceProto.TRADE;
    p.setPriceKind(kind).setPriceSource(source);
  } else {
    p.setPriceKind(PriceKindProto.CLOSE).setPriceSource(PriceSourceProto.QUOTE);
    notSet.push({ field: "price", reason: "the vendor sent bid/ask only; a mid is not computed" });
  }
  if (!ref.fintekkersUuid) notSet.push({ field: "security.uuid", reason: "not in data/identifiers.json: resolve with Security.Search before storing" });
  return { proto: p, notSet };
}

/** A readable view of a PriceProto (only the fields this normaliser sets). */
export function summarize(p: PriceMsg): PriceSummary {
  const dec = (has: boolean, d: ReturnType<PriceMsg["getPrice"]>) => (has && d ? toCanonicalString(decodeDecimal(d)) : null);
  const ts = p.getAsOf()!;
  const t = ts.getTimestamp()!;
  const sec = p.getSecurity();
  const raw = sec?.getUuid()?.getRawUuid_asU8();
  return {
    objectType: enumName(ObjectTypeProto, p.getObjectType()),
    security: {
      uuid: raw && raw.length ? uuidString(raw) : null,
      identifiers: (sec?.getIdentifiersList() ?? []).map((i) => ({
        type: enumName(IdentifierTypeProto, i.getIdentifierType()),
        value: i.getIdentifierValue(),
      })),
    },
    asOf: {
      timestamp: new Date(t.getSeconds() * 1000 + t.getNanos() / 1e6).toISOString().replace(".000Z", "Z"),
      timeZone: ts.getTimeZone(),
    },
    price: dec(p.hasPrice(), p.getPrice()),
    bid: dec(p.hasBid(), p.getBid()),
    ask: dec(p.hasAsk(), p.getAsk()),
    priceType: enumName(PriceTypeProto, p.getPriceType()),
    priceSource: enumName(PriceSourceProto, p.getPriceSource()),
    priceKind: enumName(PriceKindProto, p.getPriceKind()),
  };
}

export function staleFlags(timeUtc: string, asOf: string | null, maxAgeHours: number): Flag[] {
  if (!asOf) return [];
  const age = hoursBetween(timeUtc, asOf);
  if (age > maxAgeHours) {
    return [{ code: "stale", message: `quoted ${age.toFixed(1)} hours before the as-of ${asOf} (max ${maxAgeHours})` }];
  }
  if (age < 0) return [{ code: "afterAsOf", message: `quoted ${(-age).toFixed(1)} hours after the as-of ${asOf}` }];
  return [];
}

export function normalize(file: ParsedFile, lookup: (t: IdType, v: string) => Lookup, opts: NormalizeOptions = {}): NormalizeResult {
  const maxAgeHours = opts.maxAgeHours ?? DEFAULT_MAX_AGE_HOURS;
  const asOf = opts.asOf ?? file.asOf;
  const rows: ResultRow[] = file.rows.map((r): ResultRow => {
    if (!r.ok) return { line: r.line, status: "rejected", error: r.error, raw: r.raw };
    const q = r.quote;
    const identifier = { type: q.idType, value: q.id };
    const found = lookup(q.idType, q.id);
    if (!found.ok) {
      return {
        line: r.line,
        status: "unmapped",
        identifier,
        reason: found.reason,
        values: {
          ...(q.bid !== undefined ? { bid: q.bid } : {}),
          ...(q.ask !== undefined ? { ask: q.ask } : {}),
          ...(q.price ? { price: q.price.value, priceField: q.price.field } : {}),
          timeUtc: q.timeUtc,
        },
        raw: r.raw,
      };
    }
    const { proto, notSet } = buildPrice(q, found.security);
    const bytes = proto.serializeBinary();
    return {
      line: r.line,
      status: "normalized",
      identifier,
      security: { name: found.security.name, fintekkersUuid: found.security.fintekkersUuid },
      sourceTime: q.sourceTime,
      price: summarize(PriceProto.deserializeBinary(bytes)),
      proto: Buffer.from(bytes).toString("base64"),
      flags: staleFlags(q.timeUtc, asOf, maxAgeHours),
      converted: q.price?.given ? [{ field: q.price.field, sent: q.price.given, stored: q.price.value }] : [],
      unused: q.unused,
      notSet,
    };
  });
  const count = (s: ResultRow["status"]) => rows.filter((r) => r.status === s).length;
  return {
    format: file.format,
    synthetic: file.synthetic,
    asOf,
    asOfFrom: opts.asOf ? "request" : file.asOf ? "file" : "none",
    maxAgeHours,
    summary: {
      rows: rows.length,
      normalized: count("normalized"),
      unmapped: count("unmapped"),
      rejected: count("rejected"),
      stale: rows.filter((r) => r.status === "normalized" && r.flags.some((f) => f.code === "stale")).length,
    },
    problems: [...file.problems, ...(asOf ? [] : ["no as-of (in the file or the request): stale check skipped"])],
    rows,
  };
}
