/**
 * `npm run record`: how data/ was produced. Not needed to run the project.
 *
 * Runs the page's own server load (fetchFreeCorporateBond, copied from
 * ui-service) against the live services on the FinTekkers box, with no
 * broker and no key, through a recording proxy on loopback:
 *
 *   page code ──grpc──▶ proxy (127.0.0.1:random) ──grpc──▶ ledger    127.0.0.1:8082
 *                                                        valuation 127.0.0.1:8080
 *
 * So every request recorded is exactly one the page sends. Then the
 * calculator grid (CALCULATOR_GRID below), with the page's own
 * RunCorporateBondMeasures and the same arguments its load passes, through
 * the same proxy. Read only: Security.Search and Valuation.RunValuation.
 *
 * - securities.jsonl: every SecurityProto Security.Search returned (the
 *   CoreWeave notes, by ISIN);
 * - valuation.jsonl: each Valuation.RunValuation request and the live
 *   response, for the page's 23 calls on load plus the grid; a failed grid
 *   call stops the recorder, so data/ never holds a partial grid;
 * - load.json: the page load's result over the live services, which a test
 *   compares with the same load over the mock;
 * - index.json: when, where, the load's "now", the grid.
 *
 * Env: LEDGER_ADDR, VALUATION_ADDR (defaults above).
 * Run as: npm run record (vite-node, for the $lib / $ledger aliases).
 */
import * as grpc from "@grpc/grpc-js";
import Decimal from "decimal.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  IdentifierTypeProto,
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
  type SecurityProto,
} from "../shared/ledger";
import { measureName, summarizeValuationRequest, valuationKey } from "../mock-services/src/keys";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const VALUATION = process.env.VALUATION_ADDR ?? "127.0.0.1:8080";

/**
 * The calculator grid: valuation requests recorded beyond the page's own
 * load, so the mock answers the calculator for these clean prices at the
 * load's default trade date (today in New York at recording). Each price
 * gets the load's main call (CRWV_MEASURES on 100 face) and its DV01 call
 * ($1,000,000 face); the 21 sweep points are shared by every price at that
 * trade date and are recorded by the load itself.
 */
export const CALCULATOR_GRID = { from: "60", to: "110", step: "0.125" };

/** The grid's prices, shortest form: "60", "60.125", "60.25", … */
export function gridPrices(grid = CALCULATOR_GRID): string[] {
  const out: string[] = [];
  for (let p = new Decimal(grid.from); p.lte(grid.to); p = p.plus(grid.step)) {
    out.push(p.toFixed());
  }
  return out;
}

const insecure = grpc.credentials.createInsecure();
const ledger = new SecurityClient(LEDGER, insecure);
const valuation = new ValuationClient(VALUATION, insecure);

const b64 = (m: { serializeBinary(): Uint8Array }) =>
  Buffer.from(m.serializeBinary()).toString("base64");

const valuations = new Map<string, Record<string, unknown>>();
const securities = new Map<string, SecurityProto>();
let label = "page load";
let securitySearches = 0;
const securityKey = (s: SecurityProto) =>
  `${s.getUuid()?.getRawUuid_asB64()}|${timestampMillis(s.getAsOf())}`;

const isoDate = (d: { getYear(): number; getMonth(): number; getDay(): number } | undefined) =>
  d && d.getYear()
    ? `${d.getYear()}-${String(d.getMonth()).padStart(2, "0")}-${String(d.getDay()).padStart(2, "0")}`
    : null;

async function startProxy(): Promise<{ server: grpc.Server; addr: string }> {
  const server = new grpc.Server();
  server.addService(SecurityServiceDef as grpc.ServiceDefinition, {
    search: (
      call: grpc.ServerWritableStream<
        InstanceType<typeof QuerySecurityRequestProto>,
        InstanceType<typeof QuerySecurityResponseProto>
      >
    ) => {
      securitySearches++;
      const upstream = ledger.search(call.request);
      upstream.on("data", (r: InstanceType<typeof QuerySecurityResponseProto>) => {
        for (const s of r.getSecurityResponseList()) {
          if (!securities.has(securityKey(s))) securities.set(securityKey(s), s);
        }
        call.write(r);
      });
      upstream.on("end", () => call.end());
      upstream.on("error", (e: grpc.ServiceError) => {
        console.error(`[record] Security.Search failed upstream: ${e.code} ${e.details}`);
        call.destroy(e);
      });
    },
  });
  server.addService(ValuationServiceDef as grpc.ServiceDefinition, {
    runValuation: (
      call: grpc.ServerUnaryCall<
        InstanceType<typeof ValuationRequestProto>,
        InstanceType<typeof ValuationResponseProto>
      >,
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
          line.settlementDate = isoDate(res.getSettlementDate());
          line.measureResults = Object.fromEntries(
            res
              .getMeasureResultsList()
              .map((e: any) => [measureName(e.getMeasure()), decimalString(e.getMeasureDecimalValue())])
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
    server.bindAsync("127.0.0.1:0", grpc.ServerCredentials.createInsecure(), (e, p) =>
      e ? reject(e) : resolve(p)
    )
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
const bond = await import("$lib/server/free-corporate-bond");
const corporate = await import("$lib/free/corporateBond");
const valuationLib = await import("$lib/valuation");
const { FetchSecurityProtoByIdentifier } = await import("$lib/security");

const KEY = "mockrepos-recorder"; // not a key: the proxy and services need none
const now = new Date();
const load = await bond.fetchFreeCorporateBond(KEY, new URLSearchParams(), now);
if (load.calc.status !== "ok") throw new Error(`The live load's calculator is ${load.calc.status}`);
if (load.sweep.status !== "ok") throw new Error(`The live load's sweep is ${load.sweep.status}`);
const tradeDate = load.input.tradeDate;
const pageValuations = valuations.size;

// The calculator grid, with the load's own arguments.
label = "calculator grid";
const security = await FetchSecurityProtoByIdentifier(
  IdentifierTypeProto.ISIN,
  corporate.CRWV_ISIN,
  KEY
);
const prices = gridPrices();
const calls: [string, number[], string][] = prices.flatMap((p) => [
  [p, bond.CRWV_MEASURES, bond.CALC_FACE] as [string, number[], string],
  [p, bond.DV01_MEASURES, bond.DV01_FACE] as [string, number[], string],
]);
let next = 0;
async function worker() {
  while (next < calls.length) {
    const [p, measures, face] = calls[next++];
    const run = await valuationLib.RunCorporateBondMeasures(security, p, tradeDate, measures, KEY, {
      directedQuantity: face,
    });
    if (!run.settlementDate || run.values.size === 0) {
      throw new Error(`Grid price ${p}: no settlement date or measures`);
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
server.forceShutdown();
const errors = [...valuations.values()].filter((v) => v.error);
if (errors.length) throw new Error(`${errors.length} recorded valuations failed`);

// ------------------------------------------------------------------ write
const securityLines = [...securities.values()].map((s) => ({
  uuid: UUID.fromUUIDProto(s.getUuid())?.toString(),
  asOf: new Date(timestampMillis(s.getAsOf())).toISOString(),
  assetClass: s.getAssetClass(),
  productType: s.getProductType(),
  issuer: s.getIssuerName(),
  ids: s
    .getIdentifiersList()
    .map((i) => `${i.getIdentifierType()}:${i.getIdentifierValue()}`)
    .join(" "),
  proto: b64(s),
}));
jsonl(join(DATA, "securities.jsonl"), securityLines);
// Page load first (in call order), then the grid by price.
const lines = [...valuations.values()];
const page = lines.filter((l) => l.label === "page load");
const grid = lines
  .filter((l) => l.label !== "page load")
  .sort(
    (a, b) =>
      new Decimal(a.cleanPrice as string).comparedTo(b.cleanPrice as string) ||
      String(a.directedQuantity).localeCompare(String(b.directedQuantity))
  );
jsonl(join(DATA, "valuation.jsonl"), [...page, ...grid]);
writeFileSync(join(DATA, "load.json"), JSON.stringify(load, null, 2) + "\n");
writeFileSync(
  join(DATA, "index.json"),
  JSON.stringify(
    {
      recordedAt: new Date().toISOString(),
      now: now.toISOString(),
      tradeDate,
      settlementDate: load.calc.data.settlementDate,
      recordedFrom: { securityService: LEDGER, valuationService: VALUATION },
      package: "@fintekkers/ledger-models",
      isin: corporate.CRWV_ISIN,
      securities: securityLines.length,
      securitySearches,
      valuations: valuations.size,
      pageValuations,
      calculatorGrid: { ...CALCULATOR_GRID, tradeDate, prices: prices.length },
    },
    null,
    2
  ) + "\n"
);
console.log(
  `[record] ${securityLines.length} securities, ${valuations.size} valuations (${pageValuations} on load), trade date ${tradeDate}, settles ${load.calc.data.settlementDate}`
);
process.exit(0);
