/**
 * Records data/prices and data/securities.jsonl from the live FinTekkers
 * services. Not needed to run the project: data/ is committed. Run it only
 * on the FinTekkers box, where the services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * Adapted from var-calculator/scripts/record.ts. It sends the page's own
 * requests (the builders in web/src/lib/server/closes.ts) straight to
 * ledger-service (Security.Search by CUSIP or EXCH_TICKER) and price-service
 * (Price.Search by SECURITY_ID), with no broker and no API key, and saves
 * each returned message's bytes unchanged:
 *
 * - data/securities.jsonl: one SecurityProto per series in SERIES.
 * - data/prices/<file>.jsonl: one line per PriceProto, oldest first, for the
 *   fixed window FROM..TO, so a re-record gives the same files as long as
 *   the history is not restated.
 * - data/index.json: when and from where, plus a per-series summary.
 *
 * data/calendars.json and data/synthetic/ are hand-written; not touched.
 * A truncated or warned response stops the recording rather than saving
 * part of it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { UUID, decimalString, timestampMillis, type PriceProtoT, type SecurityProtoT } from "../shared/ledger";
import {
  MAX_SEARCH_RESULTS,
  createPriceSearch,
  createSecuritySearch,
  priceSearchRequest,
  securityIdFilter,
  securitySearchRequest,
} from "../web/src/lib/server/closes";
import { SERIES } from "../web/src/lib/server/validation";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");

const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";
/** The recorded window, inclusive: about six months to the last close. */
export const FROM = "2026-06-01T00:00:00Z";
export const TO = "2026-12-05T23:59:59Z";

const b64 = (m: { serializeBinary(): Uint8Array }) => Buffer.from(m.serializeBinary()).toString("base64");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
/** A decimal field as recorded: its string, or null when unset. */
const dec = (has: boolean, d: Parameters<typeof decimalString>[0]) => (has ? decimalString(d) ?? null : null);

export function securityLine(id: string, identifierType: number, s: SecurityProtoT): string {
  return JSON.stringify({
    id,
    identifierType,
    uuid: UUID.fromUUIDProto(s.getUuid())?.toString(),
    productType: s.getProductType(),
    asOf: iso(timestampMillis(s.getAsOf())),
    proto: b64(s),
  });
}

export function priceLine(p: PriceProtoT): string {
  return JSON.stringify({
    asOf: iso(timestampMillis(p.getAsOf())),
    price: dec(p.hasPrice(), p.getPrice()),
    bid: dec(p.hasBid(), p.getBid()),
    ask: dec(p.hasAsk(), p.getAsk()),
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
    series: {},
  };
  mkdirSync(join(DATA, "prices"), { recursive: true });

  for (const spec of SERIES) {
    const found = (await securitySearch(securitySearchRequest(spec.identifier, spec.identifierType))).flatMap((r) =>
      r.getSecurityResponseList()
    );
    if (found.length !== 1) throw new Error(`${spec.id}: expected 1 security, got ${found.length}`);
    securityLines.push(securityLine(spec.id, spec.identifierType, found[0]));
    const uuid = UUID.fromUUIDProto(found[0].getUuid());
    if (!uuid) throw new Error(`${spec.id}'s security has no uuid`);

    const responses = await priceSearch(
      priceSearchRequest(securityIdFilter(uuid.toString()), MAX_SEARCH_RESULTS, Date.parse(TO) / 1000, Date.parse(FROM) / 1000)
    );
    for (const r of responses) {
      const summary = r.getErrorsOrWarnings();
      if (r.getTruncated() || summary?.getErrorsList().length || summary?.getWarningsList().length) {
        throw new Error(`${spec.id}: the price search was cut short; record in date windows instead.`);
      }
    }
    const prices = responses
      .flatMap((r) => r.getPriceResponseList())
      .sort((a, b) => timestampMillis(a.getAsOf()) - timestampMillis(b.getAsOf()));
    if (!prices.length) throw new Error(`${spec.id}: no prices`);
    writeFileSync(join(DATA, "prices", spec.file), prices.map(priceLine).join("\n") + "\n");
    const first = JSON.parse(priceLine(prices[0]));
    const last = JSON.parse(priceLine(prices[prices.length - 1]));
    delete first.proto;
    delete last.proto;
    index.series[spec.id] = {
      securityUuid: uuid.toString(),
      productType: found[0].getProductType(),
      file: `prices/${spec.file}`,
      rows: prices.length,
      withBidAsk: prices.filter((p) => p.hasBid() && p.hasAsk()).length,
      withoutPrice: prices.filter((p) => !p.hasPrice()).length,
      first,
      last,
    };
    console.log(`${spec.id}: ${prices.length} prices, ${first.asOf} to ${last.asOf}`);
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
