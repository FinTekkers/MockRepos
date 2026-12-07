/**
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed (copied from correlation-matrix and
 * sofr-compounding, which recorded it with the same requests). Run it only
 * on the FinTekkers box, where the services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *   RECORD_OUT=/some/dir npm run record     # write somewhere other than data/
 *
 * Adapted from correlation-matrix/scripts/record.ts (from var-calculator,
 * fx-forwards and sigma-moves): the same tickers and window, plus the SOFR
 * series (SERIES_ID "SOFR") for the last month of fixings. It sends the
 * page's own requests (the builders in web/src/lib/server/closes.ts)
 * straight to ledger-service (Security.Search) and price-service
 * (Price.Search), with no broker and no API key, and saves each returned
 * message's bytes unchanged:
 *
 * - data/securities.jsonl: one SecurityProto per ticker (EXCH_TICKER), then
 *   the SOFR series (SERIES_ID).
 * - data/prices/<TICKER>.jsonl: one line per PriceProto, oldest first, for
 *   the fixed window FROM..TO (about three years; AAPL and NVDA have
 *   closes only from 13 Oct 2025); data/prices/SOFR.jsonl for
 *   SOFR_FROM..TO.
 * - data/index.json: when and from where, plus a per-series summary.
 *
 * A truncated or warned response stops the recording rather than saving
 * part of it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { IdentifierTypeProto, UUID, decimalString, timestampMillis, type PriceProtoT, type SecurityProtoT } from "../shared/ledger";
import {
  MAX_SEARCH_RESULTS,
  createPriceSearch,
  createSecuritySearch,
  priceSearchRequest,
  securityIdFilter,
  securitySearchRequest,
} from "../web/src/lib/server/closes";
import { SOFR_ID, TICKERS } from "../web/src/lib/server/optimizer";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = process.env.RECORD_OUT ?? join(ROOT, "data");

const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";
/** The recorded window, inclusive: three years to the last close. */
export const FROM = "2023-12-01T00:00:00Z";
export const TO = "2026-12-05T23:59:59Z";
/** SOFR: the last month of fixings is enough for the latest rate. */
export const SOFR_FROM = "2026-11-04T00:00:00Z";

const b64 = (m: { serializeBinary(): Uint8Array }) => Buffer.from(m.serializeBinary()).toString("base64");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

export function securityLine(ticker: string, s: SecurityProtoT, key = "ticker"): string {
  return JSON.stringify({
    [key]: ticker,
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
    window: { from: FROM, to: TO },
    tickers: {},
    series: {},
  };
  mkdirSync(join(DATA, "prices"), { recursive: true });

  const jobs = [
    ...TICKERS.map((ticker) => ({ ticker, type: IdentifierTypeProto.EXCH_TICKER, from: FROM, key: "ticker", into: index.tickers })),
    { ticker: SOFR_ID, type: IdentifierTypeProto.SERIES_ID, from: SOFR_FROM, key: "identifier", into: index.series },
  ];
  for (const { ticker, type, from, key, into } of jobs) {
    const found = (await securitySearch(securitySearchRequest(ticker, type))).flatMap((r) => r.getSecurityResponseList());
    if (found.length !== 1) throw new Error(`${ticker}: expected 1 security, got ${found.length}`);
    securityLines.push(securityLine(ticker, found[0], key));
    const uuid = UUID.fromUUIDProto(found[0].getUuid());
    if (!uuid) throw new Error(`${ticker}'s security has no uuid`);

    const responses = await priceSearch(
      priceSearchRequest(securityIdFilter(uuid.toString()), MAX_SEARCH_RESULTS, Date.parse(TO) / 1000, Date.parse(from) / 1000)
    );
    for (const r of responses) {
      const summary = r.getErrorsOrWarnings();
      if (r.getTruncated() || summary?.getErrorsList().length || summary?.getWarningsList().length) {
        throw new Error(`${ticker}: the price search was cut short; record in date windows instead.`);
      }
    }
    const prices = responses
      .flatMap((r) => r.getPriceResponseList())
      .sort((a, b) => timestampMillis(a.getAsOf()) - timestampMillis(b.getAsOf()));
    if (!prices.length) throw new Error(`${ticker}: no prices`);
    const file = `prices/${ticker}.jsonl`;
    writeFileSync(join(DATA, file), prices.map(priceLine).join("\n") + "\n");
    const first = prices[0];
    const last = prices[prices.length - 1];
    into[ticker] = {
      securityUuid: uuid.toString(),
      productType: found[0].getProductType(),
      file,
      rows: prices.length,
      first: { asOf: iso(timestampMillis(first.getAsOf())), price: decimalString(first.getPrice()) },
      last: { asOf: iso(timestampMillis(last.getAsOf())), price: decimalString(last.getPrice()) },
    };
    console.log(`${ticker}: ${prices.length} prices, ${into[ticker].first.asOf} to ${into[ticker].last.asOf}`);
  }

  writeFileSync(join(DATA, "securities.jsonl"), securityLines.join("\n") + "\n");
  writeFileSync(join(DATA, "index.json"), JSON.stringify(index, null, 2) + "\n");
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
