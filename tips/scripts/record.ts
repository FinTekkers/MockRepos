/**
 * `npm run record`: how data/ was produced. Not needed to run the project.
 *
 * Runs the page's own server load (fetchFreeTips, copied from ui-service)
 * against the live services on the FinTekkers box, with no broker and no
 * key, through a recording proxy on loopback:
 *
 *   page code ──grpc──▶ proxy (127.0.0.1:random) ──grpc──▶ ledger 127.0.0.1:8082
 *                                                        price  127.0.0.1:8083
 *                                                        valuation 127.0.0.1:8080
 *
 * So every request recorded is exactly one the page sends. Then:
 * - securities.jsonl: every SecurityProto Security.Search returned (the
 *   TIPS by CUSIP, and the RATES list cpi.ts scans for the CPI-U series);
 * - prices/*.jsonl: the full price history of each security whose prices
 *   the page reads (the TIPS, CPI-U NSA), read separately with
 *   readAllPrices so the mock holds every row any of the page's searches
 *   could return; a truncated or warned read stops the recorder;
 * - valuation.jsonl: each Valuation.RunValuation request and the live
 *   response (or error), for the page's three calls on load plus the
 *   calculator grid (CALCULATOR_GRID below);
 * - transcript.jsonl: each Security/Price search the page made, with a
 *   digest of the live answer, so a test can check the mock answers the
 *   same;
 * - load.json: the page load's result over the live services, which a test
 *   compares with the same load over the mock.
 *
 * Env: LEDGER_ADDR, PRICE_ADDR, VALUATION_ADDR (defaults above);
 * RECORD_TODAY=YYYY-MM-DD, the load's "today" (default: now). The page
 * shows the latest FedInvest price at most 7 days old; when the price
 * loader has stalled, pick a day within 7 days of the latest price.
 * Run as: npm run record (vite-node, for the $lib / $ledger aliases).
 */
import * as grpc from "@grpc/grpc-js";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FieldProto,
  Identifier,
  PositionFilter,
  PriceClient,
  PriceService,
  QueryPriceRequestProto,
  QueryPriceResponseProto,
  QuerySecurityRequestProto,
  QuerySecurityResponseProto,
  SecurityClient,
  SecurityServiceDef,
  UUID,
  ValuationClient,
  ValuationRequestProto,
  ValuationResponseProto,
  ValuationServiceDef,
  decimalString,
  timestampMillis,
  type PriceProto,
  type SecurityProto,
} from "../shared/ledger";
import { summarizeValuationRequest, valuationKey } from "../mock-services/src/keys";
import { priceDigest, securityDigest } from "../mock-services/src/digest";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE = process.env.PRICE_ADDR ?? "127.0.0.1:8083";
const VALUATION = process.env.VALUATION_ADDR ?? "127.0.0.1:8080";

/**
 * The calculator grid: valuation requests recorded beyond the page's own
 * load, so the mock can answer common calculator inputs. All at the
 * page's price date, CPI-U readings and $1,000 face.
 * - clean price (per 100): FREE_TIPS_MEASURES and ACCRUED_INTEREST;
 * - assumed inflation (percent a year): PRESENT_VALUE_CASHFLOWS at the
 *   page's price.
 */
export const CALCULATOR_GRID = {
  prices: ["95", "97", "98", "99", "100", "101", "102", "103", "105"],
  inflation: ["0", "1", "1.5", "2", "2.3", "2.5", "3", "3.5", "4", "5"],
};

const insecure = grpc.credentials.createInsecure();
const ledger = new SecurityClient(LEDGER, insecure);
const price = new PriceClient(PRICE, insecure);
const valuation = new ValuationClient(VALUATION, insecure);

const b64 = (m: { serializeBinary(): Uint8Array }) =>
  Buffer.from(m.serializeBinary()).toString("base64");

type Exchange = { rpc: string; request: string; digest: unknown };
const transcript: Exchange[] = [];
const valuations = new Map<string, Record<string, unknown>>();
const securities = new Map<string, SecurityProto>();
let label = "page load";
const securityKey = (s: SecurityProto) =>
  `${s.getUuid()?.getRawUuid_asB64()}|${timestampMillis(s.getAsOf())}`;

function forwardStream<Req, Res>(
  rpc: string,
  call: (req: Req) => grpc.ClientReadableStream<Res>,
  onDone: (req: Req, responses: Res[]) => void
) {
  return (server: grpc.ServerWritableStream<Req, Res>) => {
    const responses: Res[] = [];
    const upstream = call(server.request);
    upstream.on("data", (r: Res) => {
      responses.push(r);
      server.write(r);
    });
    upstream.on("end", () => {
      onDone(server.request, responses);
      server.end();
    });
    upstream.on("error", (e: grpc.ServiceError) => {
      console.error(`[record] ${rpc} failed upstream: ${e.code} ${e.details}`);
      server.destroy(e);
    });
  };
}

async function startProxy(): Promise<{ server: grpc.Server; addr: string }> {
  const server = new grpc.Server();
  server.addService(SecurityServiceDef as grpc.ServiceDefinition, {
    search: forwardStream(
      "Security.Search",
      (r: InstanceType<typeof QuerySecurityRequestProto>) => ledger.search(r),
      (req, responses: InstanceType<typeof QuerySecurityResponseProto>[]) => {
        for (const r of responses) {
          const list = r.getSecurityResponseList();
          // The longest answer (the RATES list) sets the order.
          if (list.length > securities.size) {
            const before = new Map(securities);
            securities.clear();
            for (const s of list) securities.set(securityKey(s), s);
            for (const [k, s] of before) if (!securities.has(k)) securities.set(k, s);
          } else {
            for (const s of list) if (!securities.has(securityKey(s))) securities.set(securityKey(s), s);
          }
        }
        transcript.push({ rpc: "Security.Search", request: b64(req), digest: securityDigest(responses) });
      }
    ),
  });
  server.addService(PriceService as grpc.ServiceDefinition, {
    search: forwardStream(
      "Price.Search",
      (r: InstanceType<typeof QueryPriceRequestProto>) => price.search(r),
      (req, responses: InstanceType<typeof QueryPriceResponseProto>[]) => {
        transcript.push({ rpc: "Price.Search", request: b64(req), digest: priceDigest(responses) });
      }
    ),
  });
  server.addService(ValuationServiceDef as grpc.ServiceDefinition, {
    runValuation: (
      call: grpc.ServerUnaryCall<InstanceType<typeof ValuationRequestProto>, InstanceType<typeof ValuationResponseProto>>,
      callback: grpc.sendUnaryData<InstanceType<typeof ValuationResponseProto>>
    ) => {
      const req = call.request;
      const key = valuationKey(req);
      valuation.runValuation(req, (err: grpc.ServiceError | null, res: any) => {
        const line: Record<string, unknown> = {
          key,
          label,
          ...summarizeValuationRequest(req),
        };
        if (err) {
          line.error = { code: err.code, details: err.details };
        } else {
          line.measureResults = Object.fromEntries(
            res.getMeasureResultsList().map((e: any) => [e.getMeasure(), decimalString(e.getMeasureDecimalValue())])
          );
          line.cashflows = res.getCashflowsList().length;
          line.response = b64(res);
        }
        line.request = b64(req);
        if (!valuations.has(key)) valuations.set(key, line);
        callback(err, res);
      });
    },
  });
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync("127.0.0.1:0", grpc.ServerCredentials.createInsecure(), (e, p) => (e ? reject(e) : resolve(p)))
  );
  return { server, addr: `127.0.0.1:${port}` };
}

function jsonl(file: string, lines: unknown[]) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
}

const { server, addr } = await startProxy();
process.env.MOCK_GRPC_ADDR = addr;
// After MOCK_GRPC_ADDR is set: grpc-auth.ts reads it on import.
const tips = await import("$lib/server/free-tips");
const cpi = await import("$lib/cpi");
const valuationLib = await import("$lib/valuation");
const closes = await import("$lib/server/closes");
const { FetchSecurityProtoByCusip } = await import("$lib/security");

const KEY = "mockrepos-recorder"; // not a key: the proxy and services need none
// The load's "today" (it picks the latest price within 7 days of it):
// RECORD_TODAY=YYYY-MM-DD (noon UTC), else now.
const recordedAt = new Date().toISOString();
const today = process.env.RECORD_TODAY
  ? new Date(`${process.env.RECORD_TODAY}T12:00:00Z`)
  : new Date();
const load = await tips.fetchFreeTips(KEY, today);
for (const section of ["security", "price", "cpi", "valuation", "projection"] as const) {
  if (!load[section].ok) {
    throw new Error(`The live load's ${section} section is unavailable: ${(load[section] as any).message}`);
  }
}
const pageTranscript = [...transcript];

// The calculator grid, on the page's own inputs.
label = "calculator grid";
const proto = await FetchSecurityProtoByCusip(tips.FREE_TIPS_CUSIP, KEY);
const security = tips.securityView(proto)!;
const priceView = load.price.ok ? load.price.data : null!;
const { readings } = await cpi.fetchCpiReadings(priceView.date, KEY);
if (!readings) throw new Error("No CPI-U readings for the grid");
const inputs = (p: string) => ({
  mode: "cusip" as const,
  cusip: security.cusip,
  price: p,
  cpiReadings: readings,
  settlementDate: priceView.date,
});
for (const p of CALCULATOR_GRID.prices) {
  for (const measures of [tips.FREE_TIPS_MEASURES, tips.FREE_TIPS_ACCRUAL_MEASURES]) {
    const run = await valuationLib.RunTipsMeasures(inputs(p), measures, KEY, {
      security: proto,
      directedQuantity: security.faceValue,
    });
    if ("error" in run) throw new Error(`Grid price ${p}: ${run.error}`);
  }
}
for (const rate of CALCULATOR_GRID.inflation) {
  const run = await valuationLib.RunTipsMeasures(inputs(priceView.value), tips.FREE_TIPS_PROJECTION_MEASURES, KEY, {
    security: proto,
    directedQuantity: security.faceValue,
    assumedInflationRate: rate,
  });
  if ("error" in run) throw new Error(`Grid inflation ${rate}: ${run.error}`);
}

// Full price histories of the securities the page reads prices for.
const cpiSeriesId = await cpi.findCpiUSeriesId(KEY);
if (!cpiSeriesId) throw new Error("No CPI-U NSA series");
const tipsUuid = UUID.fromUUIDProto(proto.getUuid())!.toString();
const priceSearch: import("$lib/server/closes").PriceSearch = (request) =>
  new Promise((resolve, reject) => {
    const out: InstanceType<typeof QueryPriceResponseProto>[] = [];
    const s = price.search(request);
    s.on("data", (r) => out.push(r));
    s.on("end", () => resolve(out));
    s.on("error", reject);
  });
const histories: Record<string, { uuid: string; file: string; prices: PriceProto[] }> = {};
for (const [name, uuid] of [
  ["TIPS-91282CPU9", tipsUuid],
  ["CPI-U-NSA-CUUR0000SA0", cpiSeriesId],
] as const) {
  const filter = new PositionFilter();
  filter.addObjectFilter(FieldProto.SECURITY_ID, new UUID(UUID.fromString(uuid)) as unknown as Identifier);
  // readAllPrices throws PriceHistoryIncompleteError on any truncated or
  // warned response: never a partial history.
  const prices = await closes.readAllPrices(priceSearch, filter.toProto(), new Date());
  prices.sort((a, b) => timestampMillis(a.getAsOf()) - timestampMillis(b.getAsOf()));
  histories[name] = { uuid, file: `prices/${name}.jsonl`, prices };
}
server.forceShutdown();

// ------------------------------------------------------------------ write
// In the order the live RATES search returned them: ledger-service's
// in-memory store has no defined order, and the mock returns matches in
// file order, so the page's searches get the live order back.
const securityLines = [...securities.values()]
  .map((s) => ({
    uuid: UUID.fromUUIDProto(s.getUuid())?.toString(),
    asOf: new Date(timestampMillis(s.getAsOf())).toISOString(),
    assetClass: s.getAssetClass(),
    productType: s.getProductType(),
    ids: s.getIdentifiersList().map((i) => `${i.getIdentifierType()}:${i.getIdentifierValue()}`).join(" "),
    proto: b64(s),
  }));
jsonl(join(DATA, "securities.jsonl"), securityLines);
for (const h of Object.values(histories)) {
  jsonl(
    join(DATA, h.file),
    h.prices.map((p) => ({
      asOf: new Date(timestampMillis(p.getAsOf())).toISOString(),
      price: decimalString(p.getPrice()),
      proto: b64(p),
    }))
  );
}
jsonl(join(DATA, "valuation.jsonl"), [...valuations.values()]);
jsonl(join(DATA, "transcript.jsonl"), pageTranscript);
writeFileSync(join(DATA, "load.json"), JSON.stringify(load, null, 2) + "\n");
const first = (ps: PriceProto[]) => ps[0] && { asOf: new Date(timestampMillis(ps[0].getAsOf())).toISOString(), price: decimalString(ps[0].getPrice()) };
writeFileSync(
  join(DATA, "index.json"),
  JSON.stringify(
    {
      recordedAt,
      today: today.toISOString(),
      recordedFrom: { securityService: LEDGER, priceService: PRICE, valuationService: VALUATION },
      package: "@fintekkers/ledger-models",
      cusip: tips.FREE_TIPS_CUSIP,
      securities: securityLines.length,
      prices: Object.fromEntries(
        Object.entries(histories).map(([name, h]) => [
          name,
          { securityUuid: h.uuid, file: h.file, rows: h.prices.length, first: first(h.prices), last: first(h.prices.slice(-1)) },
        ])
      ),
      valuations: valuations.size,
      calculatorGrid: CALCULATOR_GRID,
      pageRequests: pageTranscript.length + [...valuations.values()].filter((v) => v.label === "page load").length,
    },
    null,
    2
  ) + "\n"
);
console.log(
  `[record] ${securityLines.length} securities, ${Object.values(histories).map((h) => h.prices.length).join(" + ")} prices, ${valuations.size} valuations, ${pageTranscript.length} searches; price date ${priceView.date}`
);
process.exit(0);
