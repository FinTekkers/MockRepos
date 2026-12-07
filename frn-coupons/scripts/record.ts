/**
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where the
 * services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * Adapted from fx-forwards/scripts/record.ts. It sends the page's own
 * requests (the builders in web/src/lib/server/closes.ts) straight to
 * ledger-service (Security.Search by CUSIP for each FRN in FRN_CUSIPS, and
 * by SERIES_ID "UST_13W_HIGH_DISCOUNT_RATE") and price-service
 * (Price.Search by SECURITY_ID, auctions from INDEX_FROM on), with no
 * broker and no API key, and saves each returned message's bytes
 * unchanged:
 *
 * - data/securities.jsonl: the FRNs (TREASURY_FRN, product type 5) and the
 *   series (T_BILL_13_WEEK_SERIES, 36).
 * - data/prices/UST_13W_HIGH_DISCOUNT_RATE.jsonl: one line per PriceProto,
 *   oldest first.
 * - data/index.json: when and from where, plus a summary.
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
} from "../web/src/lib/server/closes";
import { FRN_CUSIPS, INDEX_ID } from "../web/src/lib/server/frn";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");

const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";
/** The series goes back to 2014; keep what the outstanding FRNs need
 * (the oldest is dated 31 Jan 2025) plus a margin. */
const INDEX_FROM = "2024-12-01";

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
    frns: {},
    series: {},
  };
  mkdirSync(join(DATA, "prices"), { recursive: true });

  const one = async (id: string, type: number): Promise<SecurityProtoT> => {
    const found = (await securitySearch(securitySearchRequest(id, type as any))).flatMap((r) =>
      r.getSecurityResponseList()
    );
    if (found.length !== 1) throw new Error(`${id}: expected 1 security, got ${found.length}`);
    securityLines.push(securityLine(id, found[0]));
    return found[0];
  };

  for (const cusip of FRN_CUSIPS) {
    const s = await one(cusip, IdentifierTypeProto.CUSIP);
    index.frns[cusip] = {
      uuid: UUID.fromUUIDProto(s.getUuid())?.toString(),
      productType: s.getProductType(),
      spreadPct: decimalString(s.getFrnExtension()?.getSpread()),
    };
    console.log(`${cusip}: product type ${s.getProductType()}`);
  }

  const series = await one(INDEX_ID, IdentifierTypeProto.SERIES_ID);
  const uuid = UUID.fromUUIDProto(series.getUuid());
  if (!uuid) throw new Error(`${INDEX_ID}'s security has no uuid`);
  const nowS = Math.ceil(Date.now() / 1000);
  const lowerS = Date.parse(`${INDEX_FROM}T00:00:00Z`) / 1000;
  const responses = await priceSearch(
    priceSearchRequest(securityIdFilter(uuid.toString()), MAX_SEARCH_RESULTS, nowS, lowerS)
  );
  for (const r of responses) {
    const summary = r.getErrorsOrWarnings();
    if (r.getTruncated() || summary?.getErrorsList().length || summary?.getWarningsList().length) {
      throw new Error(`${INDEX_ID}: the price search was cut short.`);
    }
  }
  const prices = responses
    .flatMap((r) => r.getPriceResponseList())
    .sort((a, b) => timestampMillis(a.getAsOf()) - timestampMillis(b.getAsOf()));
  if (!prices.length) throw new Error(`${INDEX_ID}: no prices`);
  const file = `prices/${INDEX_ID}.jsonl`;
  writeFileSync(join(DATA, file), prices.map(priceLine).join("\n") + "\n");
  const first = prices[0];
  const last = prices[prices.length - 1];
  index.series[INDEX_ID] = {
    identifierType: IdentifierTypeProto.SERIES_ID,
    productType: series.getProductType(),
    securityUuid: uuid.toString(),
    file,
    rows: prices.length,
    first: { asOf: iso(timestampMillis(first.getAsOf())), price: decimalString(first.getPrice()) },
    last: { asOf: iso(timestampMillis(last.getAsOf())), price: decimalString(last.getPrice()) },
  };
  console.log(`${INDEX_ID}: ${prices.length} auctions, ${index.series[INDEX_ID].first.asOf} to ${index.series[INDEX_ID].last.asOf}`);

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
