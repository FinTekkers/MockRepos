/**
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where the
 * services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * Adapted from fx-forwards/scripts/record.ts (itself sigma-moves'). It sends
 * the page's own requests (web/src/lib/server/closes.ts's builders) to
 * ledger-service (Security.Search, SERIES_ID CUUR0000SA0) and price-service
 * (Price.Search by SECURITY_ID, the whole history), with no broker and no
 * API key, and saves each returned message's bytes unchanged:
 *
 * - data/securities.jsonl: the CPI-U NSA series security.
 * - data/prices/CPI-U.jsonl: one line per PriceProto, oldest first.
 * - data/index.json: when and from where, plus a summary.
 *
 * A truncated or warned price answer stops the recording.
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
import { CPI_SERIES_ID } from "../web/src/lib/server/cpi";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";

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
  mkdirSync(join(DATA, "prices"), { recursive: true });

  const found = (
    await securitySearch(securitySearchRequest(CPI_SERIES_ID, IdentifierTypeProto.SERIES_ID))
  ).flatMap((r) => r.getSecurityResponseList());
  if (found.length !== 1) throw new Error(`${CPI_SERIES_ID}: expected 1 security, got ${found.length}`);
  const uuid = UUID.fromUUIDProto(found[0].getUuid())!.toString();

  const responses = await priceSearch(
    priceSearchRequest(securityIdFilter(uuid), MAX_SEARCH_RESULTS, Math.ceil(Date.now() / 1000))
  );
  for (const r of responses) {
    const s = r.getErrorsOrWarnings();
    if (r.getTruncated() || s?.getErrorsList().length || s?.getWarningsList().length) {
      throw new Error("The price search was cut short; record in date windows instead.");
    }
  }
  const prices = responses
    .flatMap((r) => r.getPriceResponseList())
    .sort((a, b) => timestampMillis(a.getAsOf()) - timestampMillis(b.getAsOf()));
  if (!prices.length) throw new Error("no CPI prices");

  writeFileSync(join(DATA, "securities.jsonl"), securityLine(CPI_SERIES_ID, found[0]) + "\n");
  writeFileSync(join(DATA, "prices/CPI-U.jsonl"), prices.map(priceLine).join("\n") + "\n");
  const first = prices[0];
  const last = prices[prices.length - 1];
  const index = {
    recordedAt: new Date().toISOString(),
    recordedFrom: { securityService: LEDGER_ADDR, priceService: PRICE_ADDR },
    package: "@fintekkers/ledger-models",
    series: {
      [CPI_SERIES_ID]: {
        identifierType: IdentifierTypeProto.SERIES_ID,
        securityUuid: uuid,
        file: "prices/CPI-U.jsonl",
        rows: prices.length,
        first: { asOf: iso(timestampMillis(first.getAsOf())), price: decimalString(first.getPrice()) },
        last: { asOf: iso(timestampMillis(last.getAsOf())), price: decimalString(last.getPrice()) },
      },
    },
  };
  writeFileSync(join(DATA, "index.json"), JSON.stringify(index, null, 2) + "\n");
  console.log(JSON.stringify(index, null, 2));
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
