/**
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where the
 * services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * It sends the page's own requests (web/src/lib/server/requests.ts) for
 * each entry of data/universe.json straight to ledger-service and
 * price-service, with no broker and no API key, and saves each returned
 * message's bytes unchanged:
 *
 * - data/securities.jsonl: one SecurityProto per universe entry (the one
 *   Security.Search answer; anything but exactly one match stops it).
 * - data/prices.jsonl: the latest PriceProto at or before the entry's
 *   priceAsOf (Price.Search, SECURITY_ID, limit 1).
 * - data/portfolios.jsonl: every PortfolioProto Portfolio.Search returns
 *   for universe.json's portfolioNameFilter.
 * - data/index.json: when and from where, plus counts.
 *
 * Read-only: only Search RPCs are sent. Transactions are never recorded:
 * the mock starts with an empty book and keeps what the page books in
 * memory. Any error or warning in a response stops the recording.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  IdentifierTypeProto,
  ProductTypeProto,
  UUID,
  decimalString,
  enumName,
  timestampMillis,
  type PortfolioProto,
  type PriceProto,
  type SecurityProto,
} from "../shared/ledger";
import { searchPortfolios, searchPrices, searchSecurities } from "../web/src/lib/server/grpc";
import {
  latestPriceRequest,
  portfolioSearchRequest,
  securitySearchRequest,
  type IdentifierType,
} from "../web/src/lib/server/requests";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";

const b64 = (m: { serializeBinary(): Uint8Array }) => Buffer.from(m.serializeBinary()).toString("base64");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");

export function securityLine(identifier: string, s: SecurityProto): string {
  return JSON.stringify({
    identifier,
    uuid: UUID.fromUUIDProto(s.getUuid())?.toString(),
    productType: enumName(ProductTypeProto, s.getProductType()),
    description: s.getDescription(),
    proto: b64(s),
  });
}

export function priceLine(identifier: string, p: PriceProto): string {
  return JSON.stringify({
    identifier,
    securityUuid: UUID.fromUUIDProto(p.getSecurity()?.getUuid())?.toString(),
    asOf: iso(timestampMillis(p.getAsOf())),
    price: decimalString(p.getPrice()),
    proto: b64(p),
  });
}

export function portfolioLine(p: PortfolioProto): string {
  return JSON.stringify({
    uuid: UUID.fromUUIDProto(p.getUuid())?.toString(),
    name: p.getPortfolioName(),
    proto: b64(p),
  });
}

function rejectWarnings(what: string, summary: { getErrorsList(): unknown[]; getWarningsList(): unknown[] } | undefined) {
  if (summary && (summary.getErrorsList().length || summary.getWarningsList().length)) {
    throw new Error(`${what}: the response carried errors or warnings; nothing saved.`);
  }
}

async function main() {
  const universe = JSON.parse(readFileSync(join(DATA, "universe.json"), "utf8"));
  const now = Date.now();
  const securityLines: string[] = [];
  const priceLines: string[] = [];

  for (const entry of universe.securities as { identifier: string; type: string; priceAsOf: string }[]) {
    const type = IdentifierTypeProto[entry.type as keyof typeof IdentifierTypeProto] as IdentifierType;
    const found = (await searchSecurities(securitySearchRequest(entry.identifier, type, now), LEDGER_ADDR)).flatMap(
      (r) => r.getSecurityResponseList()
    );
    if (found.length !== 1) throw new Error(`${entry.identifier}: expected 1 security, got ${found.length}`);
    const security = found[0];
    const id = UUID.fromUUIDProto(security.getUuid())?.toString();
    if (!id) throw new Error(`${entry.identifier}: the security has no uuid`);
    securityLines.push(securityLine(entry.identifier, security));

    const responses = await searchPrices(latestPriceRequest(id, Date.parse(entry.priceAsOf)), PRICE_ADDR);
    for (const r of responses) rejectWarnings(`${entry.identifier} prices`, r.getErrorsOrWarnings());
    const prices = responses.flatMap((r) => r.getPriceResponseList());
    if (prices.length !== 1) throw new Error(`${entry.identifier}: expected 1 price, got ${prices.length}`);
    priceLines.push(priceLine(entry.identifier, prices[0]));
    console.log(
      `${entry.identifier}: ${enumName(ProductTypeProto, security.getProductType())} ${id}, last ${decimalString(
        prices[0].getPrice()
      )} at ${iso(timestampMillis(prices[0].getAsOf()))}`
    );
  }

  const portfolios = (
    await searchPortfolios(portfolioSearchRequest(universe.portfolioNameFilter, now), LEDGER_ADDR)
  ).flatMap((r) => r.getPortfolioResponseList());
  if (!portfolios.length) throw new Error(`no portfolio matches "${universe.portfolioNameFilter}"`);
  console.log(`portfolios: ${portfolios.map((p) => p.getPortfolioName()).join(", ")}`);

  writeFileSync(join(DATA, "securities.jsonl"), securityLines.join("\n") + "\n");
  writeFileSync(join(DATA, "prices.jsonl"), priceLines.join("\n") + "\n");
  writeFileSync(join(DATA, "portfolios.jsonl"), portfolios.map(portfolioLine).join("\n") + "\n");
  writeFileSync(
    join(DATA, "index.json"),
    JSON.stringify(
      {
        recordedAt: new Date(now).toISOString(),
        recordedFrom: { ledgerService: LEDGER_ADDR, priceService: PRICE_ADDR },
        package: "@fintekkers/ledger-models",
        files: {
          "securities.jsonl": securityLines.length,
          "prices.jsonl": priceLines.length,
          "portfolios.jsonl": portfolios.length,
        },
        portfolioNameFilter: universe.portfolioNameFilter,
      },
      null,
      2
    ) + "\n"
  );
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
