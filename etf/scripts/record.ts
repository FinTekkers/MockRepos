/**
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where the
 * services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * Read-only: Security.Search on ledger-service and SecurityMetric.Search /
 * GetLatest on price-service, with no broker and no API key. Each returned
 * message is saved unchanged:
 *
 * - data/securities.jsonl: every SecurityProto the page's own lookup
 *   ($lib/security identifierSearchRequest, EXCH_TICKER) returned.
 * - data/metrics/<TICKER>.jsonl: every SearchSecurityMetricResponseProto
 *   streamed for the fund's whole stored history of each metric the page
 *   reads (SHARES_OUTSTANDING, NAV_PER_SHARE, TOTAL_NET_ASSETS,
 *   EXPENSE_RATIO): no start date, ending on the recording date (UTC).
 * - data/index.json: when and from where, plus a per-series summary.
 *
 * Each line is {"…readable fields…", "proto": "<base64 of the message's
 * binary encoding>"}. `proto` is the data; the other fields are a readable,
 * diffable summary of it (mock-services/test checks they agree).
 *
 * Then it checks the recording: the page's exact SecurityMetric requests
 * (the ledger-models wrapper's getHistory from the fund's searchFrom, the
 * EXPENSE_RATIO history from the AUM start and GetLatest on it, as
 * web/src/lib/server/free-etf.ts sends them) go to the live service and to
 * the mock's services over the new data/, and any difference in the points
 * stops the recorder with nothing written.
 */
import * as grpc from "@grpc/grpc-js";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  IdentifierTypeProto,
  SearchSecurityMetricRequestProto,
  SecurityClient,
  SecurityMetricClient,
  SecurityMetricService,
  SecurityMetricTypeProto,
  UUID,
  decimalString,
  localDateIso,
  metricName,
  stampOwn,
  timestampMillis,
  toLocalDate,
  type GetLatestSecurityMetricRequestProtoT,
  type GetLatestSecurityMetricResponseProtoT,
  type QuerySecurityResponseProtoT,
  type SearchSecurityMetricRequestProtoT,
  type SearchSecurityMetricResponseProtoT,
  type SecurityMetricFetcher,
  type SecurityProtoT,
} from "../shared/ledger";
import { identifierSearchRequest } from "../web/src/lib/security";
import { ETF_FUNDS } from "../web/src/lib/free/etf/funds";
import { ETF_METRICS, ETF_RATIO_METRIC } from "../web/src/lib/server/free-etf";
import { metricGetLatest, metricSearch } from "../mock-services/src/services";
import { seriesFrom, type Store } from "../mock-services/src/store";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";
const METRICS = [...ETF_METRICS, ETF_RATIO_METRIC];
const OPTIONS = { "grpc.max_receive_message_length": 64 * 1024 * 1024 };

const b64 = (m: { serializeBinary(): Uint8Array }) =>
  Buffer.from(m.serializeBinary()).toString("base64");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

export function securityLine(ticker: string, s: SecurityProtoT): string {
  return JSON.stringify({
    ticker,
    uuid: UUID.fromUUIDProto(s.getUuid())?.toString(),
    asOf: iso(timestampMillis(s.getAsOf())),
    proto: b64(s),
  });
}

/** A Search message's summary: metric, point count, first and last point. */
export function metricLine(
  ticker: string,
  m: SearchSecurityMetricResponseProtoT
): string {
  const s = m.getSeries()!;
  const points = s.getPointsList();
  const point = (i: number) =>
    points[i]
      ? [localDateIso(points[i].getObservationDate()!), decimalString(points[i].getValue())]
      : null;
  return JSON.stringify({
    ticker,
    metric: metricName(s.getMetric()),
    points: points.length,
    first: point(0),
    last: point(points.length - 1),
    proto: b64(m),
  });
}

function streamAll<Res>(stream: grpc.ClientReadableStream<Res>): Promise<Res[]> {
  return new Promise((resolve, reject) => {
    const out: Res[] = [];
    stream.on("data", (r: Res) => out.push(r));
    stream.on("end", () => resolve(out));
    stream.on("error", reject);
  });
}

/** Each message's points as "date=value" lines, for comparing two answers. */
function pointsOf(series: ({ getPointsList(): any[] } | undefined)[]): string[] {
  return series.flatMap((s) =>
    (s?.getPointsList() ?? []).map(
      (p) => `${localDateIso(p.getObservationDate())}=${decimalString(p.getValue())}`
    )
  );
}

/**
 * A fetcher that sends each request to the live service and to the mock's
 * services over `store`, and throws when their points differ.
 */
function teeFetcher(
  live: InstanceType<typeof SecurityMetricClient>,
  store: Store,
  label: string
): SecurityMetricFetcher {
  const same = (what: string, a: string[], b: string[]) => {
    if (a.join("\n") !== b.join("\n")) {
      throw new Error(
        `${label} ${what}: the mock answered ${b.length} points, live ${a.length}`
      );
    }
    console.log(`  ${label} ${what}: ${a.length} points, mock identical`);
  };
  return {
    async search(request: SearchSecurityMetricRequestProtoT) {
      const got = await streamAll(live.search(request));
      const mock = metricSearch(store, request);
      same(
        `Search ${metricName(request.getMetricsList()[0])} ${localDateIso(request.getStartDate()!)}..${localDateIso(request.getEndDate()!)}`,
        pointsOf(got.map((m) => m.getSeries())),
        pointsOf(mock.map((m) => m.getSeries()))
      );
      return got;
    },
    getLatest(request: GetLatestSecurityMetricRequestProtoT) {
      return new Promise<GetLatestSecurityMetricResponseProtoT>((resolve, reject) =>
        live.getLatest(request, (err, got) => {
          if (err) return reject(err);
          try {
            same(
              `GetLatest ${metricName(request.getMetricsList()[0])} on ${localDateIso(request.getDate()!)}`,
              pointsOf(got.getSeriesList()),
              pointsOf(metricGetLatest(store, request).getSeriesList())
            );
            resolve(got);
          } catch (e) {
            reject(e);
          }
        })
      );
    },
    createOrUpdate() {
      return Promise.reject(new Error("the recorder reads only"));
    },
  };
}

async function main() {
  const now = new Date();
  const asOf = now.toISOString().slice(0, 10);
  const securities = new SecurityClient(LEDGER_ADDR, grpc.credentials.createInsecure(), OPTIONS);
  const metrics = new SecurityMetricClient(PRICE_ADDR, grpc.credentials.createInsecure(), OPTIONS);
  const securityLines: string[] = [];
  const metricLines: Record<string, string[]> = {};
  const messages: SearchSecurityMetricResponseProtoT[] = [];
  const index: Record<string, any> = {
    recordedAt: now.toISOString(),
    recordedFrom: { securityService: LEDGER_ADDR, securityMetricService: PRICE_ADDR },
    package: "@fintekkers/ledger-models",
    funds: {},
  };
  const uuids: Record<string, InstanceType<typeof UUID>> = {};

  for (const fund of ETF_FUNDS) {
    const found = (
      await streamAll<QuerySecurityResponseProtoT>(
        securities.search(identifierSearchRequest(IdentifierTypeProto.EXCH_TICKER, fund.ticker))
      )
    ).flatMap((r) => r.getSecurityResponseList());
    if (!found.length) throw new Error(`No security found for ${fund.ticker}`);
    securityLines.push(...found.map((s) => securityLine(fund.ticker, s)));
    const uuid = UUID.fromUUIDProto(found[0].getUuid());
    if (!uuid) throw new Error(`${fund.ticker}'s security has no uuid`);
    uuids[fund.ticker] = uuid;
    index.funds[fund.ticker] = { securityUuid: uuid.toString(), file: `metrics/${fund.ticker}.jsonl`, series: {} };
    metricLines[fund.ticker] = [];

    for (const metric of METRICS) {
      const request = stampOwn(new SearchSecurityMetricRequestProto())
        .setSecurityId(uuid.toUUIDProto())
        .setMetricsList([SecurityMetricTypeProto[metric as keyof typeof SecurityMetricTypeProto]])
        .setEndDate(toLocalDate(asOf).toProto());
      const got = await streamAll<SearchSecurityMetricResponseProtoT>(metrics.search(request));
      if (!got.length) throw new Error(`${fund.ticker} ${metric}: no Search message`);
      messages.push(...got);
      metricLines[fund.ticker].push(...got.map((m) => metricLine(fund.ticker, m)));
      const points = got.flatMap((m) => m.getSeries()?.getPointsList() ?? []);
      const day = (i: number) => (points[i] ? localDateIso(points[i].getObservationDate()!) : null);
      index.funds[fund.ticker].series[metric] = {
        messages: got.length,
        points: points.length,
        first: day(0),
        last: day(points.length - 1),
      };
      console.log(`${fund.ticker} ${metric}: ${points.length} points in ${got.length} messages, ${day(0)} to ${day(points.length - 1)}`);
    }
  }

  // The page's own requests, live vs the mock over what was just recorded.
  const store: Store = { securities: [], series: seriesFrom(messages) };
  for (const fund of ETF_FUNDS) {
    const service = new SecurityMetricService({
      fetcher: teeFetcher(metrics, store, fund.ticker),
    });
    const uuid = uuids[fund.ticker];
    for (const metric of ETF_METRICS) {
      await service.getHistory(metric, uuid, fund.searchFrom, asOf);
    }
    const tna = await service.getHistory("TOTAL_NET_ASSETS", uuid, fund.searchFrom, asOf);
    if (tna.points.length) {
      const aumStart = tna.points[0].date;
      await service.getHistory(ETF_RATIO_METRIC, uuid, aumStart, asOf);
      await service.get(ETF_RATIO_METRIC, [uuid], aumStart);
    }
  }

  mkdirSync(join(DATA, "metrics"), { recursive: true });
  writeFileSync(join(DATA, "securities.jsonl"), securityLines.join("\n") + "\n");
  for (const [ticker, lines] of Object.entries(metricLines)) {
    writeFileSync(join(DATA, "metrics", `${ticker}.jsonl`), lines.join("\n") + "\n");
  }
  writeFileSync(join(DATA, "index.json"), JSON.stringify(index, null, 2) + "\n");
  securities.close();
  metrics.close();
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
