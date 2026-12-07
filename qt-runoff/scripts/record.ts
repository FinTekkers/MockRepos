/**
 * `npm run record`: how data/ was produced. Not needed to run the project.
 *
 * Runs the page's own holdings load for the 24-month horizon (loadHoldings,
 * web/src/lib/server/holdings.ts) against the live ledger-service on the
 * FinTekkers box, with no broker and no key, through a recording proxy on
 * loopback:
 *
 *   page code ──grpc──▶ proxy (127.0.0.1:random) ──grpc──▶ ledger 127.0.0.1:8082 (Position, Security)
 *
 * So every request recorded is exactly one the page sends. Read only:
 * Position.Search and Security.Search; nothing is written to any service.
 * (Adapted from cash-ladder/scripts/record.ts.)
 *
 * - positions.jsonl: every PositionProto the one Position.Search returned,
 *   in stream order;
 * - securities.jsonl: each Security.Search request (base64), its key
 *   (keys.ts) and the live response(s), with a readable summary;
 * - index.json: when and where, the as-of date, and the Position.Search
 *   request, response stamp and chunk sizes.
 *
 * Any error, any warning or a security with no terms stops the recorder
 * before it writes.
 *
 * Env: AS_OF (default: the latest Wednesday on or before today, the H.4.1
 * week SOMA is loaded for), LEDGER_ADDR.
 */
import * as grpc from "@grpc/grpc-js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PositionClient,
  PositionService,
  QueryPositionResponseProto,
  SecurityClient,
  SecurityServiceDef,
  type QueryPositionRequestProto,
  type SummaryProto,
} from "../shared/ledger";
import { positionSummary, requestKey, securitySummary } from "../mock-services/src/keys";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";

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
        securities.set(key, { key, ...securitySummary(responses), request: b64(request), responses: responses.map(b64) });
      }),
  });
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync("127.0.0.1:0", grpc.ServerCredentials.createInsecure(), (e, p) => (e ? reject(e) : resolve(p)))
  );
  return { server, addr: `127.0.0.1:${port}` };
}

const jsonl = (lines: unknown[]) => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";

const { server, addr } = await startProxy();
process.env.MOCK_GRPC_ADDR = addr; // read by web/src/lib/server/grpc.ts on each call
const { loadHoldings } = await import("../web/src/lib/server/holdings");
const { HORIZON_MONTHS } = await import("../web/src/lib/server/runoff-page");
const { monthsFrom } = await import("../web/src/lib/runoff/runoff");

const started = Date.now();
// Throws if a Security.Search fails or finds nothing.
const { holdings } = await loadHoldings(AS_OF, monthsFrom(AS_OF, HORIZON_MONTHS));
server.forceShutdown();
if (!positionSearch) problems.push("no Position.Search was recorded");
if (problems.length) {
  console.error(problems.slice(0, 20).join("\n"));
  throw new Error(`${problems.length} problems; data/ not written.`);
}

// ------------------------------------------------------------------ write
mkdirSync(DATA, { recursive: true });
const ps = positionSearch!;
const positions = ps.responses.flatMap((r) => r.getPositionsList());
const header = QueryPositionResponseProto.deserializeBinary(ps.responses[0].serializeBinary());
header.clearPositionsList();
header.clearPositionRequest();
writeFileSync(join(DATA, "positions.jsonl"), jsonl(positions.map((p) => ({ ...positionSummary(p), proto: b64(p) }))));
// In the positions' order.
const order = new Map(holdings.map((h, i) => [h.securityId, i]));
const sorted = [...securities.values()].sort(
  (a: any, b: any) => (order.get(a.securities[0]?.securityId) ?? 0) - (order.get(b.securities[0]?.securityId) ?? 0)
);
writeFileSync(join(DATA, "securities.jsonl"), jsonl(sorted));
const pkg = JSON.parse(readFileSync(join(ROOT, "node_modules/@fintekkers/ledger-models/package.json"), "utf8"));
writeFileSync(
  join(DATA, "index.json"),
  JSON.stringify(
    {
      recordedAt: new Date().toISOString(),
      recordedFrom: { ledgerService: LEDGER },
      package: `@fintekkers/ledger-models@${pkg.version}`,
      asOf: AS_OF,
      portfolio: "Federal Reserve SOMA Holdings",
      horizonMonths: HORIZON_MONTHS,
      securitySearches: securities.size,
      positionSearch: {
        file: "positions.jsonl",
        rows: positions.length,
        chunks: ps.responses.map((r) => r.getPositionsList().length),
        readable: ps.request.toObject(),
        request: b64(ps.request),
        // The first response's stamp: object type and version (no warnings).
        responseHeader: b64(header),
      },
    },
    null,
    2
  ) + "\n"
);
console.log(
  `[record] ${AS_OF}: ${positions.length} positions, ${securities.size} security searches, in ${Date.now() - started} ms`
);
process.exit(0);
