/**
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where the
 * services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * It sends the page's own requests (the builders in web/src/lib/server/
 * closes.ts) straight to ledger-service (Security.Search) and price-service
 * (Price.Search), with no broker and no API key, and saves each returned
 * message's bytes unchanged:
 *
 * - data/securities.jsonl: one line per SecurityProto returned.
 * - data/prices/<TICKER>.jsonl: one line per PriceProto, oldest first.
 * - data/index.json: when and from where, plus a per-ticker summary.
 *
 * Each line is {"…readable fields…", "proto": "<base64 of the message's
 * binary encoding>"}. `proto` is the data; the other fields are a readable,
 * diffable summary of it (mock-services/test checks they agree).
 *
 * A history over the service's 10,000-row cap stops the recording rather
 * than saving part of it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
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
} from "../web/src/lib/server/closes";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");

/** The page's tickers (web/src/lib/free/techVsSp500.ts TECH_TICKER, MARKET_TICKER). */
const TICKERS = ["XLK", "SPY"];
const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";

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
    tickers: {},
  };
  mkdirSync(join(DATA, "prices"), { recursive: true });

  for (const ticker of TICKERS) {
    const found = (await securitySearch(securitySearchRequest(ticker))).flatMap(
      (r) => r.getSecurityResponseList()
    );
    if (!found.length) throw new Error(`No security found for ${ticker}`);
    securityLines.push(...found.map((s) => securityLine(ticker, s)));
    const uuid = found
      .map((s) => UUID.fromUUIDProto(s.getUuid()))
      .find((u) => u !== undefined);
    if (!uuid) throw new Error(`${ticker}'s security has no uuid`);

    const responses = await priceSearch(
      priceSearchRequest(
        securityIdFilter(uuid.toString()),
        MAX_SEARCH_RESULTS,
        Math.ceil(Date.now() / 1000)
      )
    );
    for (const r of responses) {
      const summary = r.getErrorsOrWarnings();
      if (
        r.getTruncated() ||
        summary?.getErrorsList().length ||
        summary?.getWarningsList().length
      ) {
        throw new Error(
          `${ticker}: the price search was cut short; record in date windows instead.`
        );
      }
    }
    const prices = responses
      .flatMap((r) => r.getPriceResponseList())
      .sort((a, b) => timestampMillis(a.getAsOf()) - timestampMillis(b.getAsOf()));
    writeFileSync(
      join(DATA, "prices", `${ticker}.jsonl`),
      prices.map(priceLine).join("\n") + "\n"
    );
    const first = prices[0];
    const last = prices[prices.length - 1];
    index.tickers[ticker] = {
      securityUuid: uuid.toString(),
      file: `prices/${ticker}.jsonl`,
      rows: prices.length,
      first: { asOf: iso(timestampMillis(first.getAsOf())), price: decimalString(first.getPrice()) },
      last: { asOf: iso(timestampMillis(last.getAsOf())), price: decimalString(last.getPrice()) },
    };
    console.log(`${ticker}: ${prices.length} prices, ${index.tickers[ticker].first.asOf} to ${index.tickers[ticker].last.asOf}`);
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
