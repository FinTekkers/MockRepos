// The mock services, in-process (no socket): data/ agrees with itself, and
// each RPC keeps the live semantics the page relies on (price-service-rust
// src/security_metric/grpc.rs and queries.rs; ledger-service's
// Security.Search). Then one end-to-end run of the page's own load over a
// loopback gRPC server on port 0.
import { join } from "node:path";
import { readFileSync } from "node:fs";
import * as grpc from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  CreateSecurityMetricRequestProto,
  GetLatestSecurityMetricRequestProto,
  IdentifierTypeProto,
  LocalDateProto,
  SearchSecurityMetricRequestProto,
  SearchSecurityMetricResponseProto,
  SecurityMetricClient,
  SecurityMetricTypeProto,
  SecurityProto,
  UUID,
  UUIDProto,
  ZonedDateTime,
  decimalString,
  localDateIso,
  metricName,
  timestampMillis,
  toLocalDate,
} from "../../shared/ledger";
import { DATA_DIR, loadStore, readLines } from "../src/store";
import {
  MockError,
  SEARCH_CHUNK_SIZE,
  metricGetLatest,
  metricSearch,
  securitySearch,
} from "../src/services";
import { startServer } from "../src/server";
import { identifierSearchRequest } from "../../web/src/lib/security";
import { loadFreeEtf } from "../../web/src/lib/server/free-etf";

const store = loadStore();
const index = JSON.parse(readFileSync(join(DATA_DIR, "index.json"), "utf8"));
const SPY = new UUID(UUID.fromString(index.funds.SPY.securityUuid));
const TQQQ = new UUID(UUID.fromString(index.funds.TQQQ.securityUuid));
const M = SecurityMetricTypeProto;

const day = (iso: string) => toLocalDate(iso).toProto();

function search(
  uuid: InstanceType<typeof UUIDProto> | undefined,
  metrics: number[],
  from?: string,
  to?: string
) {
  const r = new SearchSecurityMetricRequestProto().setMetricsList(metrics as never);
  if (uuid) r.setSecurityId(uuid);
  if (from) r.setStartDate(day(from));
  if (to) r.setEndDate(day(to));
  return r;
}

function latest(uuids: InstanceType<typeof UUIDProto>[], metrics: number[], on?: string) {
  const r = new GetLatestSecurityMetricRequestProto()
    .setSecurityIdsList(uuids)
    .setMetricsList(metrics as never);
  if (on) r.setDate(day(on));
  return r;
}

const dates = (messages: InstanceType<typeof SearchSecurityMetricResponseProto>[]) =>
  messages.flatMap((m) =>
    m.getSeries()!.getPointsList().map((p) => localDateIso(p.getObservationDate()!))
  );

function rejects(fn: () => unknown, code: grpc.status, message: RegExp | string) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(MockError);
    expect((e as MockError).code).toBe(code);
    expect((e as MockError).message).toMatch(message);
    return;
  }
  throw new Error("expected a MockError");
}

describe("data/", () => {
  test("each line's readable fields agree with its proto", () => {
    for (const l of readLines(join(DATA_DIR, "securities.jsonl"))) {
      const s = SecurityProto.deserializeBinary(Buffer.from(l.proto, "base64"));
      expect(UUID.fromUUIDProto(s.getUuid())?.toString()).toBe(l.uuid);
      expect(new Date(timestampMillis(s.getAsOf())).toISOString().replace(".000Z", "Z")).toBe(l.asOf);
      expect(
        s.getIdentifiersList().some((i) => i.getIdentifierValue() === l.ticker)
      ).toBe(true);
    }
    for (const ticker of ["SPY", "TQQQ"]) {
      for (const l of readLines(join(DATA_DIR, "metrics", `${ticker}.jsonl`))) {
        const m = SearchSecurityMetricResponseProto.deserializeBinary(
          Buffer.from(l.proto, "base64")
        );
        const s = m.getSeries()!;
        const points = s.getPointsList();
        const at = (i: number) =>
          points[i]
            ? [localDateIso(points[i].getObservationDate()!), decimalString(points[i].getValue())]
            : null;
        expect(l.ticker).toBe(ticker);
        expect(UUID.fromUUIDProto(s.getSecurityId())?.toString()).toBe(
          index.funds[ticker].securityUuid
        );
        expect(metricName(s.getMetric())).toBe(l.metric);
        expect(points.length).toBe(l.points);
        expect(at(0)).toEqual(l.first);
        expect(at(points.length - 1)).toEqual(l.last);
      }
    }
  });

  test("index.json's per-series counts match the store", () => {
    for (const ticker of ["SPY", "TQQQ"]) {
      const uuid = ticker === "SPY" ? SPY : TQQQ;
      for (const [metric, summary] of Object.entries<any>(index.funds[ticker].series)) {
        const points = dates(metricSearch(store, search(uuid.toUUIDProto(), [M[metric as keyof typeof M]])));
        expect(points.length).toBe(summary.points);
        expect(points[0]).toBe(summary.first);
        expect(points.at(-1)).toBe(summary.last);
      }
    }
  });
});

describe("Security.Search", () => {
  test("finds each fund by EXCH_TICKER (the page's request)", () => {
    for (const [ticker, uuid] of [["SPY", SPY], ["TQQQ", TQQQ]] as const) {
      const [res] = securitySearch(
        store,
        identifierSearchRequest(IdentifierTypeProto.EXCH_TICKER, ticker)
      );
      const found = res.getSecurityResponseList();
      expect(found).toHaveLength(1);
      expect(UUID.fromUUIDProto(found[0].getUuid())?.toString()).toBe(uuid.toString());
    }
  });

  test("an unknown ticker finds nothing", () => {
    const [res] = securitySearch(
      store,
      identifierSearchRequest(IdentifierTypeProto.EXCH_TICKER, "QQQ")
    );
    expect(res.getSecurityResponseList()).toHaveLength(0);
  });
});

describe("SecurityMetric.Search", () => {
  test("bounds are inclusive and points ascend", () => {
    const all = dates(metricSearch(store, search(SPY.toUUIDProto(), [M.SHARES_OUTSTANDING])));
    const [from, to] = [all[100], all[200]];
    const got = dates(metricSearch(store, search(SPY.toUUIDProto(), [M.SHARES_OUTSTANDING], from, to)));
    expect(got[0]).toBe(from);
    expect(got.at(-1)).toBe(to);
    expect(got).toHaveLength(101);
    expect([...got].sort()).toEqual(got);
  });

  test(`a long series comes in messages of at most ${SEARCH_CHUNK_SIZE} points`, () => {
    const messages = metricSearch(store, search(SPY.toUUIDProto(), [M.SHARES_OUTSTANDING]));
    const sizes = messages.map((m) => m.getSeries()!.getPointsList().length);
    expect(sizes.length).toBe(Math.ceil(index.funds.SPY.series.SHARES_OUTSTANDING.points / SEARCH_CHUNK_SIZE));
    expect(sizes.slice(0, -1).every((n) => n === SEARCH_CHUNK_SIZE)).toBe(true);
    for (const m of messages) {
      const s = m.getSeries()!;
      expect(s.getMetric()).toBe(M.SHARES_OUTSTANDING);
      expect(UUID.fromUUIDProto(s.getSecurityId())?.toString()).toBe(SPY.toString());
      expect(s.getAsOf()?.getTimeZone()).toBe("UTC");
    }
  });

  test("nothing in range: one message with no points", () => {
    const messages = metricSearch(
      store,
      search(SPY.toUUIDProto(), [M.SHARES_OUTSTANDING], "1990-01-01", "1990-12-31")
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].getSeries()!.getPointsList()).toHaveLength(0);
    const unknown = metricSearch(store, search(UUID.random().toUUIDProto(), [M.NAV_PER_SHARE]));
    expect(unknown).toHaveLength(1);
    expect(unknown[0].getSeries()!.getPointsList()).toHaveLength(0);
  });

  test("metrics in request order, a repeat once", () => {
    const messages = metricSearch(
      store,
      search(TQQQ.toUUIDProto(), [M.EXPENSE_RATIO, M.EXPENSE_RATIO, M.NAV_PER_SHARE], "2026-11-02", "2026-11-03")
    );
    expect(messages.map((m) => m.getSeries()!.getMetric())).toEqual([M.EXPENSE_RATIO, M.NAV_PER_SHARE]);
  });

  test("invalid requests are INVALID_ARGUMENT with the service's message", () => {
    const bad = (r: InstanceType<typeof SearchSecurityMetricRequestProto>, m: RegExp | string) =>
      rejects(() => metricSearch(store, r), grpc.status.INVALID_ARGUMENT, m);
    bad(search(undefined, [M.NAV_PER_SHARE]), "security has no UUID");
    bad(search(new UUIDProto().setRawUuid(new Uint8Array(4)), [M.NAV_PER_SHARE]), "Invalid UUID length");
    bad(search(SPY.toUUIDProto(), []), "At least one metric is required");
    bad(search(SPY.toUUIDProto(), [M.UNKNOWN_SECURITY_METRIC]), "unknown security metric: UNKNOWN_SECURITY_METRIC");
    bad(search(SPY.toUUIDProto(), [99]), "unknown security metric: 99");
    bad(search(SPY.toUUIDProto(), [M.NAV_PER_SHARE], "2026-11-20", "2026-11-19"), "from date 2026-11-20 is after to date 2026-11-19");
    bad(
      search(SPY.toUUIDProto(), [M.NAV_PER_SHARE]).setStartDate(new LocalDateProto().setYear(2026).setMonth(13).setDay(1)),
      "Invalid date"
    );
  });

  test("a knowledge-time as_of is refused, not ignored", () => {
    rejects(
      () => metricSearch(store, search(SPY.toUUIDProto(), [M.NAV_PER_SHARE]).setAsOf(ZonedDateTime.now().toProto())),
      grpc.status.UNIMPLEMENTED,
      /as_of/
    );
  });
});

describe("SecurityMetric.GetLatest", () => {
  test("the latest point on or before the date; none gives a series with no points", () => {
    const res = metricGetLatest(store, latest([SPY.toUUIDProto()], [M.EXPENSE_RATIO], "2006-05-31"));
    const [series] = res.getSeriesList();
    expect(series.getPointsList()).toHaveLength(1);
    const p = series.getPointsList()[0];
    expect(localDateIso(p.getObservationDate()!)).toBe(index.funds.SPY.series.EXPENSE_RATIO.first);
    const none = metricGetLatest(store, latest([SPY.toUUIDProto()], [M.EXPENSE_RATIO], "2000-01-01"));
    expect(none.getSeriesList()).toHaveLength(1);
    expect(none.getSeriesList()[0].getPointsList()).toHaveLength(0);
  });

  test("securities in request order (a repeat once), then metrics", () => {
    const res = metricGetLatest(
      store,
      latest([TQQQ.toUUIDProto(), SPY.toUUIDProto(), TQQQ.toUUIDProto()], [M.NAV_PER_SHARE, M.SHARES_OUTSTANDING], "2026-11-30")
    );
    expect(
      res.getSeriesList().map((s) => [UUID.fromUUIDProto(s.getSecurityId())?.toString(), s.getMetric()])
    ).toEqual([
      [TQQQ.toString(), M.NAV_PER_SHARE],
      [TQQQ.toString(), M.SHARES_OUTSTANDING],
      [SPY.toString(), M.NAV_PER_SHARE],
      [SPY.toString(), M.SHARES_OUTSTANDING],
    ]);
  });

  test("invalid requests are INVALID_ARGUMENT", () => {
    const bad = (r: InstanceType<typeof GetLatestSecurityMetricRequestProto>, m: string) =>
      rejects(() => metricGetLatest(store, r), grpc.status.INVALID_ARGUMENT, m);
    bad(latest([], [M.NAV_PER_SHARE], "2026-11-30"), "security has no UUID");
    bad(latest([SPY.toUUIDProto()], [], "2026-11-30"), "At least one metric is required");
    bad(latest([SPY.toUUIDProto()], [M.NAV_PER_SHARE]), "Missing date");
  });
});

describe("the page's load over gRPC (loopback)", () => {
  let stop: () => void;
  let addr: string;
  const saved = process.env.MOCK_GRPC_ADDR;
  const now = new Date(index.recordedAt);

  beforeAll(async () => {
    const { server, port } = await startServer("127.0.0.1:0", store);
    stop = () => server.forceShutdown();
    addr = `127.0.0.1:${port}`;
    process.env.MOCK_GRPC_ADDR = addr;
  });
  afterAll(() => {
    stop?.();
    if (saved === undefined) delete process.env.MOCK_GRPC_ADDR;
    else process.env.MOCK_GRPC_ADDR = saved;
  });

  test.each(["SPY", "TQQQ"])("%s: every section loads from the recorded series", async (ticker) => {
    const data = await loadFreeEtf(ticker.toLowerCase(), now);
    const series = index.funds[ticker].series;
    expect(data.fund.ticker).toBe(ticker);
    expect(data.asOf).toBe(index.recordedAt.slice(0, 10));
    if (!data.shares.ok || !data.latest.ok || !data.flows.ok || !data.fees.ok) {
      throw new Error(`a section is unavailable: ${JSON.stringify(data)}`);
    }
    expect(data.shares.data).toHaveLength(series.SHARES_OUTSTANDING.points);
    expect(data.latest.data.date).toBe(series.SHARES_OUTSTANDING.last);
    expect(data.latest.data.stale).toBe(false);
    expect(data.flows.data.at(-1)?.month).toBe(series.TOTAL_NET_ASSETS.last.slice(0, 7));
    expect(data.fees.data.months.length).toBeGreaterThan(12);
  });

  test("an RPC the page doesn't use is UNIMPLEMENTED", async () => {
    const client = new SecurityMetricClient(addr, grpc.credentials.createInsecure());
    const err = await new Promise<grpc.ServiceError | null>((resolve) =>
      client.createOrUpdate(new CreateSecurityMetricRequestProto(), (e) => resolve(e))
    );
    client.close();
    expect(err?.code).toBe(grpc.status.UNIMPLEMENTED);
  });
});
