/**
 * Records data/ from the live FinTekkers ledger. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where
 * ledger-service listens on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 npm run record
 *
 * It sends exactly the Position.Search requests /free/soma's server load
 * makes for the latest H.4.1 week (built with somaRequest and the field
 * lists in web/src/lib/server/free-soma.ts) straight to ledger-service, with
 * no broker and no API key, and saves each returned PositionProto's bytes
 * unchanged:
 *
 * - week:    IDENTIFIER × PRODUCT_TYPE × MATURITY_DATE, DIRECTED_QUANTITY +
 *            INFLATION_COMPENSATION, trades on or before the week;
 * - prior:   PRODUCT_TYPE × MATURITY_DATE, same measures, the year-ago week;
 * - history: TRADE_DATE × TRANSACTION_TYPE × PRODUCT_TYPE, DIRECTED_QUANTITY,
 *            every trade up to the week (Holdings over time);
 * - mix:     TRADE_DATE × PRODUCT_TYPE × MATURITY_DATE, DIRECTED_QUANTITY
 *            (Maturity mix over time);
 * - probe:   TRADE_DATE, DIRECTED_QUANTITY (the caches' newer-week check).
 *
 * These are the ledger's aggregated answers, not raw transactions: SOMA's
 * full transaction history is far bigger than the page ever reads.
 *
 * Output: data/positions/<search>.jsonl, one line per PositionProto, in
 * stream order, {"…readable summary…", "proto": "<base64>"} (gzipped as
 * <search>.jsonl.gz when over 4 MB: the mix); data/index.json
 * with when and where, each request (base64), the response stamp, the
 * stream's chunk sizes and row counts. The first response's warnings are
 * kept in its stamp (the mock sends them back the same way). A response
 * carrying an error, or any warning but ledger-service's "INFLATION_
 * COMPENSATION unavailable for security …", stops the recorder, so it never
 * saves a partial answer.
 */
import * as grpc from "@grpc/grpc-js";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PositionClient,
  QueryPositionResponseProto,
  type QueryPositionRequestProtoT,
  type QueryPositionResponseProtoT,
} from "../shared/ledger";
import {
  PRIOR_WEEK_DAYS,
  SOMA_FIELDS,
  SOMA_HISTORY_FIELDS,
  SOMA_HISTORY_MEASURES,
  SOMA_MEASURES,
  SOMA_MIX_FIELDS,
  SOMA_MIX_MEASURES,
  SOMA_POSITION_FIELDS,
  SOMA_PROBE_FIELDS,
  somaRequest,
} from "../web/src/lib/server/free-soma";
import { somaWeek } from "../web/src/lib/free/soma";
import { positionSummary } from "../mock-services/src/store";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";

/** The one kind of warning a SOMA search may carry, on its first
 * response: ledger-service names each security it could not give
 * INFLATION_COMPENSATION for, and why (LS-141): not a TIPS, the cash leg,
 * or a missing CPI-U month. The measure is then absent from that row,
 * which the page handles; it ignores the warnings themselves. */
const EXPECTED_WARNING = /^INFLATION_COMPENSATION unavailable for security [0-9a-f-]{36}: /;

/** JSON Lines bigger than this are written gzipped (see below). */
const GZIP_OVER_BYTES = 4 * 1024 * 1024;

const b64 = (m: { serializeBinary(): Uint8Array }) =>
  Buffer.from(m.serializeBinary()).toString("base64");

function search(
  client: InstanceType<typeof PositionClient>,
  request: QueryPositionRequestProtoT
): Promise<QueryPositionResponseProtoT[]> {
  return new Promise((resolve, reject) => {
    const out: QueryPositionResponseProtoT[] = [];
    const stream = client.search(request);
    stream.on("data", (r: QueryPositionResponseProtoT) => out.push(r));
    stream.on("end", () => resolve(out));
    stream.on("error", reject);
  });
}

async function main() {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const week = somaWeek(null, today);
  const prior = new Date(Date.parse(week) - PRIOR_WEEK_DAYS * 864e5)
    .toISOString()
    .slice(0, 10);
  const plan: Record<string, QueryPositionRequestProtoT> = {
    week: somaRequest(week, SOMA_POSITION_FIELDS).toProto(),
    prior: somaRequest(prior, SOMA_FIELDS).toProto(),
    history: somaRequest(week, SOMA_HISTORY_FIELDS, SOMA_HISTORY_MEASURES).toProto(),
    mix: somaRequest(week, SOMA_MIX_FIELDS, SOMA_MIX_MEASURES).toProto(),
    probe: somaRequest(week, SOMA_PROBE_FIELDS, SOMA_HISTORY_MEASURES).toProto(),
  };
  const client = new PositionClient(LEDGER_ADDR, grpc.credentials.createInsecure(), {
    "grpc.max_receive_message_length": 64 * 1024 * 1024,
  });
  const pkg = JSON.parse(
    readFileSync(join(ROOT, "node_modules/@fintekkers/ledger-models/package.json"), "utf8")
  );
  const index: Record<string, any> = {
    recordedAt: now.toISOString(),
    recordedFrom: { positionService: LEDGER_ADDR },
    package: `@fintekkers/ledger-models@${pkg.version}`,
    week,
    priorWeek: prior,
    searches: {},
  };
  mkdirSync(join(DATA, "positions"), { recursive: true });
  for (const [name, request] of Object.entries(plan)) {
    const started = Date.now();
    const responses = await search(client, request);
    responses.forEach((r, i) => {
      const s = r.getErrorsOrWarnings();
      const unexpected = s
        ? [
            ...s.getErrorsList(),
            ...s.getWarningsList().filter(
              (w) => !EXPECTED_WARNING.test(w.getDetail()?.getMessageForDeveloper() ?? "")
            ),
          ]
        : [];
      if (unexpected.length || (s && i > 0)) {
        console.error(name, i, unexpected.slice(0, 5).map((w) => w.getDetail()?.getMessageForDeveloper()));
        throw new Error(`${name}: the search returned errors or unexpected warnings; not saved.`);
      }
      if (b64(r.getPositionRequest()!) !== b64(request)) {
        throw new Error(`${name}: the response does not echo the request.`);
      }
    });
    if (!responses.length) throw new Error(`${name}: no response.`);
    const positions = responses.flatMap((r) => r.getPositionsList());
    const header = QueryPositionResponseProto.deserializeBinary(
      responses[0].serializeBinary()
    );
    header.clearPositionsList();
    header.clearPositionRequest();
    const warnings = header.getErrorsOrWarnings()?.getWarningsList().length ?? 0;
    const text =
      positions.map((p) => JSON.stringify({ ...positionSummary(p), proto: b64(p) })).join("\n") +
      "\n";
    // A file over GZIP_OVER_BYTES (only the mix's, ~11 MB) is gzipped:
    // the same JSON Lines, ~0.7 MB. zlib's gzip header carries no
    // timestamp, so the same answer gives the same bytes.
    const gzip = Buffer.byteLength(text) > GZIP_OVER_BYTES;
    const file = `positions/${name}.jsonl${gzip ? ".gz" : ""}`;
    rmSync(join(DATA, `positions/${name}.jsonl${gzip ? "" : ".gz"}`), { force: true });
    writeFileSync(join(DATA, file), gzip ? gzipSync(text, { level: 9 }) : text);
    const dates = positions
      .map((p) => positionSummary(p).tradeDate)
      .filter(Boolean)
      .sort();
    index.searches[name] = {
      file,
      rows: positions.length,
      chunks: responses.map((r) => r.getPositionsList().length),
      firstResponseWarnings: warnings,
      ...(dates.length ? { firstTradeDate: dates[0], lastTradeDate: dates[dates.length - 1] } : {}),
      readable: request.toObject(),
      request: b64(request),
      // The first response's stamp: object type, version and its warnings.
      responseHeader: b64(header),
    };
    console.log(`${name}: ${positions.length} positions in ${responses.length} responses, ${Date.now() - started} ms`);
  }
  client.close();
  writeFileSync(join(DATA, "index.json"), JSON.stringify(index, null, 2) + "\n");
}

await main();
