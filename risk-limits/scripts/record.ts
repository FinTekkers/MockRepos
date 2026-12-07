/**
 * `npm run record`: how data/ was produced. Not needed to run the project.
 *
 * Runs the page's own book load (loadBook, web/src/lib/server/book.ts)
 * against the live services on the FinTekkers box, with no broker and no
 * key, through a recording proxy on loopback:
 *
 *   page code ──grpc──▶ proxy (127.0.0.1:random) ──grpc──▶ ledger    127.0.0.1:8082 (Position, Security)
 *                                                        price     127.0.0.1:8083
 *                                                        valuation 127.0.0.1:8080
 *
 * So every request recorded is exactly one the page sends. Read only:
 * Position.Search, Security.Search, Price.Search and Valuation.RunValuation;
 * nothing is written to any service.
 *
 * - positions.jsonl: every PositionProto the one Position.Search returned,
 *   in stream order (the whole portfolio; the book keeps the top TOP_N);
 * - securities.jsonl, prices.jsonl, valuation.jsonl: each request (base64),
 *   its key (keys.ts) and the live response(s), with a readable summary;
 * - index.json: when and where, the as-of date, the selection, and the
 *   Position.Search request, response stamp and chunk sizes.
 *
 * Any error, any warning on a response, or a position the load could not
 * value stops the recorder before it writes, so data/ never holds a partial
 * book.
 *
 * Env: AS_OF (default: the latest Wednesday on or before today, the H.4.1
 * week SOMA is loaded for), LEDGER_ADDR, PRICE_ADDR, VALUATION_ADDR.
 */
import * as grpc from "@grpc/grpc-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PositionClient,
  PositionService,
  PriceClient,
  PriceService,
  QueryPositionResponseProto,
  SecurityClient,
  SecurityServiceDef,
  ValuationClient,
  ValuationServiceDef,
  type QueryPositionRequestProto,
  type SummaryProto,
  type ValuationRequestProto,
  type ValuationResponseProto,
} from "../shared/ledger";
import {
  positionSummary,
  priceSummary,
  requestKey,
  securitySummary,
  valuationRequestSummary,
  valuationResponseSummary,
} from "../mock-services/src/keys";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE = process.env.PRICE_ADDR ?? "127.0.0.1:8083";
const VALUATION = process.env.VALUATION_ADDR ?? "127.0.0.1:8080";

function latestWednesday(today = new Date()): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 4) % 7));
  return d.toISOString().slice(0, 10);
}
const AS_OF = process.env.AS_OF ?? latestWednesday();

const insecure = grpc.credentials.createInsecure();
const big = { "grpc.max_receive_message_length": 64 * 1024 * 1024 };
const upstream = {
  position: new PositionClient(LEDGER, insecure, big),
  security: new SecurityClient(LEDGER, insecure, big),
  price: new PriceClient(PRICE, insecure, big),
  valuation: new ValuationClient(VALUATION, insecure, big),
};

const b64 = (m: { serializeBinary(): Uint8Array }) => Buffer.from(m.serializeBinary()).toString("base64");
const problems: string[] = [];

function checkSummary(rpc: string, s: SummaryProto | undefined) {
  for (const e of [...(s?.getErrorsList() ?? []), ...(s?.getWarningsList() ?? [])]) {
    problems.push(`${rpc}: ${e.getDetail()?.getMessageForDeveloper() || e.getDetail()?.getMessageForUser()}`);
  }
}

let positionSearch: { request: QueryPositionRequestProto; responses: InstanceType<typeof QueryPositionResponseProto>[] } | null = null;
const securities = new Map<string, Record<string, unknown>>();
const prices = new Map<string, Record<string, unknown>>();
const valuations = new Map<string, Record<string, unknown>>();

/** Forward a server stream upstream, recording the responses. */
function proxyStream<Req extends { serializeBinary(): Uint8Array }, Res>(
  rpc: string,
  call: grpc.ServerWritableStream<Req, Res>,
  open: (req: Req) => grpc.ClientReadableStream<Res>,
  done: (req: Req, responses: Res[]) => void
) {
  const responses: Res[] = [];
  const stream = open(call.request);
  stream.on("data", (r: Res) => {
    responses.push(r);
    call.write(r);
  });
  stream.on("end", () => {
    done(call.request, responses);
    call.end();
  });
  stream.on("error", (e: grpc.ServiceError) => {
    problems.push(`${rpc} failed upstream: ${e.code} ${e.details}`);
    call.emit("error", e);
  });
}

async function startProxy(): Promise<{ server: grpc.Server; addr: string }> {
  const server = new grpc.Server();
  server.addService(PositionService as grpc.ServiceDefinition, {
    search: (call: grpc.ServerWritableStream<any, any>) =>
      proxyStream("Position.Search", call, (r) => upstream.position.search(r), (request, responses) => {
        responses.forEach((r, i) => {
          checkSummary("Position.Search", r.getErrorsOrWarnings());
          if (i > 0 && r.hasErrorsOrWarnings()) problems.push("Position.Search: warnings after the first response");
        });
        positionSearch = { request, responses };
      }),
  });
  server.addService(SecurityServiceDef as grpc.ServiceDefinition, {
    search: (call: grpc.ServerWritableStream<any, any>) =>
      proxyStream("Security.Search", call, (r) => upstream.security.search(r), (request, responses) => {
        responses.forEach((r) => r.getErrorsOrWarningsList().forEach((s: SummaryProto) => checkSummary("Security.Search", s)));
        const key = requestKey(request);
        securities.set(key, {
          key,
          ...securitySummary(responses),
          request: b64(request),
          responses: responses.map(b64),
        });
      }),
  });
  server.addService(PriceService as grpc.ServiceDefinition, {
    search: (call: grpc.ServerWritableStream<any, any>) =>
      proxyStream("Price.Search", call, (r) => upstream.price.search(r), (request, responses) => {
        // `truncated` is expected: the page asks for limit 1, the latest price,
        // and the service flags that older rows matched too.
        responses.forEach((r) => checkSummary("Price.Search", r.getErrorsOrWarnings()));
        const key = requestKey(request);
        prices.set(key, { key, ...priceSummary(responses), request: b64(request), responses: responses.map(b64) });
      }),
  });
  server.addService(ValuationServiceDef as grpc.ServiceDefinition, {
    runValuation: (
      call: grpc.ServerUnaryCall<ValuationRequestProto, ValuationResponseProto>,
      callback: grpc.sendUnaryData<ValuationResponseProto>
    ) => {
      const req = call.request;
      upstream.valuation.runValuation(req, (err: grpc.ServiceError | null, res: ValuationResponseProto) => {
        const key = requestKey(req);
        const line: Record<string, unknown> = { key, ...valuationRequestSummary(req) };
        if (err) {
          problems.push(`Valuation.RunValuation failed: ${err.code} ${err.details}`);
          line.error = { code: err.code, details: err.details };
        } else {
          Object.assign(line, valuationResponseSummary(res));
          line.response = b64(res);
        }
        line.request = b64(req);
        valuations.set(key, line);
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
process.env.MOCK_GRPC_ADDR = addr; // read by web/src/lib/server/grpc.ts on each call
const { loadBook, TOP_N, VALUED_PRODUCT_TYPES, PRICE_LOOKBACK_DAYS } = await import("../web/src/lib/server/book");

const started = Date.now();
const book = await loadBook(AS_OF);
server.forceShutdown();
const unvalued = book.rows.filter((r) => r.unvalued);
if (unvalued.length) problems.push(...unvalued.map((r) => `${r.cusip}: ${r.unvalued}`));
if (!positionSearch) problems.push("no Position.Search was recorded");
if (problems.length) {
  console.error(problems.slice(0, 20).join("\n"));
  throw new Error(`${problems.length} problems; data/ not written.`);
}

// ------------------------------------------------------------------ write
const ps = positionSearch!;
const positions = ps.responses.flatMap((r) => r.getPositionsList());
const header = QueryPositionResponseProto.deserializeBinary(ps.responses[0].serializeBinary());
header.clearPositionsList();
header.clearPositionRequest();
jsonl(
  join(DATA, "positions.jsonl"),
  positions.map((p) => ({ ...positionSummary(p), proto: b64(p) }))
);
// In the book's order.
const order = new Map(book.rows.map((r, i) => [r.securityId, i]));
const byBook = (key: (l: Record<string, any>) => string) => (a: Record<string, any>, b: Record<string, any>) =>
  (order.get(key(a)) ?? 0) - (order.get(key(b)) ?? 0);
jsonl(join(DATA, "securities.jsonl"), [...securities.values()].sort(byBook((l) => l.securities[0]?.securityId)));
jsonl(join(DATA, "prices.jsonl"), [...prices.values()].sort(byBook((l) => l.prices[0]?.securityId)));
const cusipOrder = new Map(book.rows.map((r, i) => [r.cusip, i]));
jsonl(
  join(DATA, "valuation.jsonl"),
  [...valuations.values()].sort(
    (a, b) => (cusipOrder.get(String(a.ids)) ?? 0) - (cusipOrder.get(String(b.ids)) ?? 0)
  )
);
const pkg = JSON.parse(readFileSync(join(ROOT, "node_modules/@fintekkers/ledger-models/package.json"), "utf8"));
writeFileSync(
  join(DATA, "index.json"),
  JSON.stringify(
    {
      recordedAt: new Date().toISOString(),
      recordedFrom: { ledgerService: LEDGER, priceService: PRICE, valuationService: VALUATION },
      package: `@fintekkers/ledger-models@${pkg.version}`,
      asOf: AS_OF,
      portfolio: book.portfolio,
      selection: { topN: TOP_N, productTypes: VALUED_PRODUCT_TYPES, priceLookbackDays: PRICE_LOOKBACK_DAYS, text: book.selection },
      book: book.rows.length,
      securitySearches: securities.size,
      priceSearches: prices.size,
      valuations: valuations.size,
      positionSearch: {
        file: "positions.jsonl",
        rows: positions.length,
        chunks: ps.responses.map((r) => r.getPositionsList().length),
        readable: ps.request.toObject(),
        request: b64(ps.request),
        // The first response's stamp: object type and version (and warnings, none here).
        responseHeader: b64(header),
      },
    },
    null,
    2
  ) + "\n"
);
console.log(
  `[record] ${AS_OF}: ${positions.length} positions, book of ${book.rows.length}; ${securities.size} security, ${prices.size} price, ${valuations.size} valuation calls in ${Date.now() - started} ms`
);
process.exit(0);
