/**
 * Records data/ from the live FinTekkers ledger. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where
 * ledger-service listens on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 npm run record
 *
 * Read-only: it only sends Position.Search. For each as-of date in
 * data/recon-config.json it builds its requests with the app's own
 * reconRequest (web/src/lib/server/recon-load.ts) and sends them straight to
 * ledger-service, with no broker and no API key:
 *
 * 1. Trader book: the "Federal Reserve SOMA Holdings" portfolio, cut on
 *    TRADE_DATE, maturities up to config.maturityOnOrBefore. Saved
 *    unchanged: this is the ledger's real answer.
 * 2. Custodian view: the same portfolio cut on SETTLEMENT_DATE (custodians
 *    report settled positions), same window. Any real difference between
 *    the two cuts is kept and listed as a timing break. Then a small, fixed
 *    set of breaks is seeded into it (SEEDS below), and it is saved under
 *    the custodian portfolio's name ("SOMA Custodian Statement"), with the
 *    request the app sends for that name.
 * 3. One more settlement-date search with the maturity window a month
 *    wider, only to take one real SOMA holding the trader book's window
 *    leaves out, which the custodian view then also reports (the "extra
 *    position"). Not saved.
 *
 * Output: data/positions/<role>-<as-of>.jsonl, one line per PositionProto,
 * in stream order, {"…readable summary…", "proto": "<base64>"};
 * data/index.json with when and where, each request (base64 and readable),
 * the custodian's live request, the response stamp, chunk sizes and row
 * counts; data/expected-breaks.json, what the reconciliation must find per
 * as-of date (the seeds and the real timing breaks), which a test checks.
 *
 * A response carrying an error, or any warning but ledger-service's
 * MARKET_VALUE price-date and FRN-fixing notes, stops the recorder, so it
 * never saves a partial answer.
 */
import * as grpc from "@grpc/grpc-js";
import Decimal from "decimal.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FieldProto,
  IdentifierProto,
  IdentifierTypeProto,
  MeasureProto,
  PositionClient,
  PositionProto,
  QueryPositionResponseProto,
  encodeDecimal,
  parseDecimalString,
  type PositionProtoT,
  type QueryPositionRequestProtoT,
  type QueryPositionResponseProtoT,
} from "../shared/ledger";
import { CONFIG_FILE, readConfig, reconRequest, rowOf } from "../web/src/lib/server/recon-load";
import { cusipToIsin, keyOf } from "../web/src/lib/recon/key";
import type { Category } from "../web/src/lib/recon/reconcile";
import { positionSummary } from "../mock-services/src/store";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";

/** The warnings a MARKET_VALUE search may carry: the price used is from an
 * earlier day (within the 7-day lookback), or an FRN has no fixing so it
 * gets no MARKET_VALUE (the page then shows "—" and compares quantity). */
const EXPECTED_WARNINGS = [
  /^MARKET_VALUE for \S+ uses the \d{4}-\d\d-\d\d price /,
  /^MARKET_VALUE unavailable for security [0-9a-f-]{36}: MissingMarketDataError: frn\.fixings: /,
];

/** The seeded breaks: how much each one moves the custodian's figures. */
const SEEDS = {
  /** QUANTITY_BREAK: the custodian holds 25 million less face. */
  quantityShortBy: "25000000",
  /** PRICE_BREAK: the custodian's market value is 10 bp higher. */
  priceBreakFactor: "1.001",
  /** Within tolerance (MATCHED with a diff): 0.2 bp higher MV, under the
   * 0.5 bp tolerance, and a price diff well under 0.01. */
  withinToleranceFactor: "1.00002",
};

export interface ExpectedBreak {
  key: string;
  category: Category;
  hasDiff: boolean;
  seeded: boolean;
  what: string;
  /** Set when the custodian reports this security by another identifier. */
  custodianKeySource?: string;
}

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

/** The search's responses, checked: no errors, only expected warnings,
 * warnings on the first response only, each echoing the request. */
async function checkedSearch(
  client: InstanceType<typeof PositionClient>,
  name: string,
  request: QueryPositionRequestProtoT
): Promise<QueryPositionResponseProtoT[]> {
  const responses = await search(client, request);
  if (!responses.length) throw new Error(`${name}: no response.`);
  responses.forEach((r, i) => {
    const s = r.getErrorsOrWarnings();
    const unexpected = s
      ? [
          ...s.getErrorsList(),
          ...s.getWarningsList().filter((w) => {
            const msg = w.getDetail()?.getMessageForDeveloper() ?? "";
            return !EXPECTED_WARNINGS.some((re) => re.test(msg));
          }),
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
  return responses;
}

const keyOfProto = (p: PositionProtoT) => keyOf(rowOf(p)).key;
const clone = (p: PositionProtoT) => PositionProto.deserializeBinary(p.serializeBinary());

function setMeasure(p: PositionProtoT, measure: number, value: string) {
  const entry = p.getMeasuresList().find((m) => m.getMeasure() === measure);
  if (!entry) throw new Error(`no measure ${measure}`);
  entry.setMeasureDecimalValue(encodeDecimal(parseDecimalString(value)));
}

function setIsin(p: PositionProtoT) {
  const entry = p.getFieldsList().find((f) => f.getField() === FieldProto.IDENTIFIER)!;
  const any = entry.getFieldValuePacked()!;
  const id = IdentifierProto.deserializeBinary(any.getValue_asU8());
  if (id.getIdentifierType() !== IdentifierTypeProto.CUSIP) throw new Error("not a CUSIP");
  const isin = cusipToIsin(id.getIdentifierValue());
  id.setIdentifierType(IdentifierTypeProto.ISIN);
  id.setIdentifierValue(isin);
  any.setValue(id.serializeBinary());
  return isin;
}

const plusDays = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);

/** The custodian view for one date: the settled answer, its real
 * differences from the trader book, and the seeds. */
function deriveCustodian(
  trader: PositionProtoT[],
  settled: PositionProtoT[],
  wider: PositionProtoT[]
): { positions: PositionProtoT[]; expected: ExpectedBreak[] } {
  const expected: ExpectedBreak[] = [];
  const t = new Map(trader.map((p) => [keyOfProto(p), rowOf(p)]));
  const s = new Map(settled.map((p) => [keyOfProto(p), rowOf(p)]));

  // Real timing breaks: where the trade-date and settlement-date cuts differ.
  for (const key of new Set([...t.keys(), ...s.keys()])) {
    const a = t.get(key);
    const b = s.get(key);
    if (a && b && a.quantity === b.quantity && a.marketValue === b.marketValue) continue;
    let category: Category;
    let what: string;
    if (!b) {
      category = "MISSING_AT_CUSTODIAN";
      what = `Timing (real): in the trade-date cut (${a!.quantity}) but not the settlement-date cut.`;
    } else if (!a) {
      category = "MISSING_AT_TRADER";
      what = `Timing (real): in the settlement-date cut (${b.quantity}, matures ${b.maturityDate}) but no longer in the trade-date cut: the transaction that closed it settles after the as-of date.`;
    } else if (a.quantity !== b.quantity) {
      category = "QUANTITY_BREAK";
      what = `Timing (real): trade-date ${a.quantity}, settlement-date ${b.quantity}.`;
    } else {
      throw new Error(`${key}: the two cuts differ in market value only; check by hand before recording.`);
    }
    expected.push({ key, category, hasDiff: true, seeded: false, what });
  }

  // Seeds go on securities both cuts agree on exactly, in maturity order.
  const timing = new Set(expected.map((e) => e.key));
  const candidates = settled
    .filter((p) => {
      const key = keyOfProto(p);
      const row = rowOf(p);
      return !timing.has(key) && t.has(key) && row.marketValue !== null && row.identifierType === "CUSIP";
    })
    .sort((a, b) => {
      const x = rowOf(a);
      const y = rowOf(b);
      return (x.maturityDate ?? "").localeCompare(y.maturityDate ?? "") || keyOfProto(a).localeCompare(keyOfProto(b));
    });
  const bills = candidates.filter((p) => rowOf(p).productType === "TBILL");
  const notes = candidates.filter((p) => rowOf(p).productType === "TREASURY_NOTE");
  if (bills.length < 3 || notes.length < 2) throw new Error("not enough bills and notes to seed");

  const out = settled.map(clone);
  const find = (p: PositionProtoT) => out.findIndex((q) => keyOfProto(q) === keyOfProto(p));

  // 1. Missing at custodian: drop the first bill.
  const dropKey = keyOfProto(bills[0]);
  out.splice(find(bills[0]), 1);
  expected.push({
    key: dropKey,
    category: "MISSING_AT_CUSTODIAN",
    hasDiff: true,
    seeded: true,
    what: "Seeded: removed from the custodian view.",
  });

  // 2. Quantity break: the first note, 25 million face short; its MV
  //    scaled to the custodian's quantity.
  {
    const p = out[find(notes[0])];
    const row = rowOf(p);
    const qty = new Decimal(row.quantity).minus(SEEDS.quantityShortBy);
    const mv = new Decimal(row.marketValue!).times(qty).div(row.quantity).toDecimalPlaces(2);
    setMeasure(p, MeasureProto.DIRECTED_QUANTITY, qty.toString());
    setMeasure(p, MeasureProto.MARKET_VALUE, mv.toFixed(2));
    expected.push({
      key: keyOfProto(p),
      category: "QUANTITY_BREAK",
      hasDiff: true,
      seeded: true,
      what: `Seeded: custodian quantity ${SEEDS.quantityShortBy} lower (MV scaled to match).`,
    });
  }

  // 3. Price break: the second bill's MV 10 bp higher.
  {
    const p = out[find(bills[1])];
    const mv = new Decimal(rowOf(p).marketValue!).times(SEEDS.priceBreakFactor).toDecimalPlaces(2);
    setMeasure(p, MeasureProto.MARKET_VALUE, mv.toFixed(2));
    expected.push({
      key: keyOfProto(p),
      category: "PRICE_BREAK",
      hasDiff: true,
      seeded: true,
      what: "Seeded: custodian market value 10 bp higher (implied price about +0.1).",
    });
  }

  // 4. Within tolerance: the second note's MV 0.2 bp higher.
  {
    const p = out[find(notes[1])];
    const mv = new Decimal(rowOf(p).marketValue!).times(SEEDS.withinToleranceFactor).toDecimalPlaces(2);
    setMeasure(p, MeasureProto.MARKET_VALUE, mv.toFixed(2));
    expected.push({
      key: keyOfProto(p),
      category: "MATCHED",
      hasDiff: true,
      seeded: true,
      what: "Seeded: custodian market value 0.2 bp higher, inside the 0.5 bp tolerance.",
    });
  }

  // 5. Another identifier: the third bill reported by ISIN; still matches.
  {
    const p = out[find(bills[2])];
    const key = keyOfProto(p);
    const isin = setIsin(p);
    expected.push({
      key,
      category: "MATCHED",
      hasDiff: false,
      seeded: true,
      custodianKeySource: "ISIN",
      what: `Seeded: the custodian reports it by ISIN ${isin}; the key maps it back to the CUSIP.`,
    });
  }

  // 6. Extra position: a real holding just outside the trader's window.
  {
    const known = new Set([...t.keys(), ...s.keys()]);
    const extra = wider
      .filter((p) => !known.has(keyOfProto(p)) && rowOf(p).marketValue !== null)
      .sort((a, b) => (rowOf(a).maturityDate ?? "").localeCompare(rowOf(b).maturityDate ?? ""))[0];
    if (!extra) throw new Error("no extra position found in the wider window");
    out.push(clone(extra));
    expected.push({
      key: keyOfProto(extra),
      category: "MISSING_AT_TRADER",
      hasDiff: true,
      seeded: true,
      what: `Seeded: a real SOMA holding maturing ${rowOf(extra).maturityDate}, outside the trader book's window, added to the custodian view.`,
    });
  }
  return { positions: out, expected };
}

function save(name: string, positions: PositionProtoT[]) {
  const file = `positions/${name}.jsonl`;
  const text =
    positions.map((p) => JSON.stringify({ ...positionSummary(p), proto: b64(p) })).join("\n") + "\n";
  writeFileSync(join(DATA, file), text);
  return file;
}

function stamp(first: QueryPositionResponseProtoT) {
  const header = QueryPositionResponseProto.deserializeBinary(first.serializeBinary());
  header.clearPositionsList();
  header.clearPositionRequest();
  return header;
}

async function main() {
  const now = new Date();
  const config = readConfig();
  const trader = config.portfolios.find((p) => p.role === "trader")!;
  const custodian = config.portfolios.find((p) => p.role === "custodian")!;
  if (!custodian.recordedFrom) throw new Error(`${CONFIG_FILE}: custodian.recordedFrom is required`);
  const source = { name: custodian.recordedFrom, basis: custodian.basis };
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
    maturityOnOrBefore: config.maturityOnOrBefore,
    seeds: SEEDS,
    searches: {},
  };
  const allExpected: Record<string, ExpectedBreak[]> = {};
  mkdirSync(join(DATA, "positions"), { recursive: true });

  for (const asOf of config.asOfs) {
    const traderReq = reconRequest(trader, asOf, config.maturityOnOrBefore).toProto();
    const settledReq = reconRequest(source, asOf, config.maturityOnOrBefore).toProto();
    const widerReq = reconRequest(source, asOf, plusDays(config.maturityOnOrBefore, 31)).toProto();
    const appCustodianReq = reconRequest(custodian, asOf, config.maturityOnOrBefore).toProto();

    const traderRes = await checkedSearch(client, `trader ${asOf}`, traderReq);
    const settledRes = await checkedSearch(client, `settled ${asOf}`, settledReq);
    const widerRes = await checkedSearch(client, `wider ${asOf}`, widerReq);
    const traderPositions = traderRes.flatMap((r) => r.getPositionsList());
    const { positions, expected } = deriveCustodian(
      traderPositions,
      settledRes.flatMap((r) => r.getPositionsList()),
      widerRes.flatMap((r) => r.getPositionsList())
    );
    allExpected[asOf] = expected;

    const traderHeader = stamp(traderRes[0]);
    index.searches[`trader ${asOf}`] = {
      role: "trader",
      portfolio: trader.name,
      asOf,
      file: save(`trader-${asOf}`, traderPositions),
      rows: traderPositions.length,
      chunks: traderRes.map((r) => r.getPositionsList().length),
      firstResponseWarnings: traderHeader.getErrorsOrWarnings()?.getWarningsList().length ?? 0,
      readable: traderReq.toObject(),
      request: b64(traderReq),
      responseHeader: b64(traderHeader),
    };
    const custodianHeader = stamp(settledRes[0]);
    index.searches[`custodian ${asOf}`] = {
      role: "custodian",
      portfolio: custodian.name,
      asOf,
      file: save(`custodian-${asOf}`, positions),
      rows: positions.length,
      chunks: [positions.length],
      firstResponseWarnings: custodianHeader.getErrorsOrWarnings()?.getWarningsList().length ?? 0,
      readable: appCustodianReq.toObject(),
      request: b64(appCustodianReq),
      // What was actually sent to ledger-service for the settled cut.
      liveRequest: b64(settledReq),
      responseHeader: b64(custodianHeader),
    };
    console.log(
      `${asOf}: trader ${traderPositions.length}, custodian ${positions.length} (settled ${settledRes.flatMap((r) => r.getPositionsList()).length}), ${expected.length} expected breaks`
    );
    for (const e of expected) console.log(`  ${e.category.padEnd(21)} ${e.key}  ${e.what}`);
  }
  client.close();
  writeFileSync(join(DATA, "index.json"), JSON.stringify(index, null, 2) + "\n");
  writeFileSync(join(DATA, "expected-breaks.json"), JSON.stringify(allExpected, null, 2) + "\n");
}

await main();
