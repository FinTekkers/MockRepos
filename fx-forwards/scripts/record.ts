/**
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where the
 * services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * Copied from sigma-moves/scripts/record.ts. It sends the page's own
 * requests (the builders in web/src/lib/server/closes.ts) straight to
 * ledger-service (Security.Search) and price-service (Price.Search), with
 * no broker and no API key, and saves each returned message's bytes
 * unchanged:
 *
 * - data/securities.jsonl: the six FX_SPOT securities (EXCH_TICKER
 *   "EUR/USD" …) and the SOFR series (SERIES_ID "SOFR").
 * - data/prices/<EUR-USD|…|SOFR>.jsonl: one line per PriceProto, oldest
 *   first. FX: every close; SOFR: fixings from SOFR_FROM on.
 * - data/index.json: when and from where, plus a per-series summary.
 *
 * It also rebuilds data/holidays/ (scripts/holidays.ts; rules, no network).
 * data/deposit-rates.json is hand-written and illustrative; it is not
 * touched here.
 *
 * Each line is {"…readable fields…", "proto": "<base64 of the message's
 * binary encoding>"}. A history over the service's 10,000-row cap, or any
 * warning, stops the recording rather than saving part of it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  IdentifierTypeProto,
  UUID,
  decimalString,
  timestampMillis,
  type PriceProtoT,
  type SecurityProtoT,
} from "../shared/ledger";
import {
  MAX_SEARCH_RESULTS,
  createPriceSearch,
  createSecuritySearch,
  priceSearchRequest,
  securityIdFilter,
  securitySearchRequest,
  type IdentifierType,
} from "../web/src/lib/server/closes";
import { FX_PAIRS, SOFR_ID, seriesFile } from "../web/src/lib/server/fx";
import { writeHolidays } from "./holidays";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");

const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";
/** SOFR has fixings back to 2018; keep the window the FX closes need. */
const SOFR_FROM = "2025-10-01";

const SERIES: { id: string; type: IdentifierType }[] = [
  ...FX_PAIRS.map((id) => ({ id, type: IdentifierTypeProto.EXCH_TICKER })),
  { id: SOFR_ID, type: IdentifierTypeProto.SERIES_ID },
];

const b64 = (m: { serializeBinary(): Uint8Array }) =>
  Buffer.from(m.serializeBinary()).toString("base64");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

export function securityLine(id: string, s: SecurityProtoT): string {
  return JSON.stringify({
    identifier: id,
    uuid: UUID.fromUUIDProto(s.getUuid())?.toString(),
    productType: s.getProductType(),
    asOf: iso(timestampMillis(s.getAsOf())),
    proto: b64(s),
  });
}

export function priceLine(p: PriceProtoT): string {
  return JSON.stringify({
    asOf: iso(timestampMillis(p.getAsOf())),
    price: decimalString(p.getPrice()),
    proto: b64(p),
  });
}

async function main() {
  const securitySearch = createSecuritySearch(LEDGER_ADDR);
  const priceSearch = createPriceSearch(PRICE_ADDR);
  const securityLines: string[] = [];
  const index: Record<string, any> = {
    recordedAt: new Date().toISOString(),
    recordedFrom: { securityService: LEDGER_ADDR, priceService: PRICE_ADDR },
    package: "@fintekkers/ledger-models",
    series: {},
  };
  mkdirSync(join(DATA, "prices"), { recursive: true });

  for (const { id, type } of SERIES) {
    const found = (await securitySearch(securitySearchRequest(id, type))).flatMap(
      (r) => r.getSecurityResponseList()
    );
    if (found.length !== 1) throw new Error(`${id}: expected 1 security, got ${found.length}`);
    securityLines.push(securityLine(id, found[0]));
    const uuid = UUID.fromUUIDProto(found[0].getUuid());
    if (!uuid) throw new Error(`${id}'s security has no uuid`);

    const nowS = Math.ceil(Date.now() / 1000);
    const lowerS = id === SOFR_ID ? Date.parse(`${SOFR_FROM}T00:00:00Z`) / 1000 : undefined;
    const responses = await priceSearch(
      priceSearchRequest(securityIdFilter(uuid.toString()), MAX_SEARCH_RESULTS, nowS, lowerS)
    );
    for (const r of responses) {
      const summary = r.getErrorsOrWarnings();
      if (
        r.getTruncated() ||
        summary?.getErrorsList().length ||
        summary?.getWarningsList().length
      ) {
        throw new Error(`${id}: the price search was cut short; record in date windows instead.`);
      }
    }
    const prices = responses
      .flatMap((r) => r.getPriceResponseList())
      .sort((a, b) => timestampMillis(a.getAsOf()) - timestampMillis(b.getAsOf()));
    if (!prices.length) throw new Error(`${id}: no prices`);
    const file = `prices/${seriesFile(id)}`;
    writeFileSync(join(DATA, file), prices.map(priceLine).join("\n") + "\n");
    const first = prices[0];
    const last = prices[prices.length - 1];
    index.series[id] = {
      identifierType: type,
      securityUuid: uuid.toString(),
      file,
      rows: prices.length,
      first: { asOf: iso(timestampMillis(first.getAsOf())), price: decimalString(first.getPrice()) },
      last: { asOf: iso(timestampMillis(last.getAsOf())), price: decimalString(last.getPrice()) },
    };
    console.log(
      `${id}: ${prices.length} prices, ${index.series[id].first.asOf} to ${index.series[id].last.asOf}`
    );
  }

  writeFileSync(join(DATA, "securities.jsonl"), securityLines.join("\n") + "\n");
  writeFileSync(join(DATA, "index.json"), JSON.stringify(index, null, 2) + "\n");
  writeHolidays(join(DATA, "holidays"));
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
