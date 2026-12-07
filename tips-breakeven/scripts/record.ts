/**
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where the
 * services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * Adapted from fx-forwards/scripts/record.ts (itself sigma-moves'). It sends
 * the page's own requests (web/src/lib/server/breakeven.ts and closes.ts)
 * straight to ledger-service (Security.Search) and price-service
 * (Price.Search), with no broker and no API key, and saves each returned
 * message's bytes unchanged:
 *
 * - data/securities.jsonl: the outstanding TIPS, notes and bonds on the
 *   price date (PRODUCT_TYPE + MATURITY_DATE > price date), and the CPI-U
 *   NSA series (SERIES_ID CUUR0000SA0).
 * - data/prices/fedinvest-<date>.jsonl: the prices stamped on the price
 *   date, kept only for the securities above (the live answer also holds
 *   bills and FRNs, which the page ignores).
 * - data/prices/CPI-U.jsonl: CPI-U NSA monthly levels from CPI_FROM on.
 * - data/index.json: when and from where, plus a summary.
 *
 * Any truncated or warned price answer stops the recording rather than
 * saving part of it.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  IdentifierTypeProto,
  UUID,
  decimalString,
  localDateString,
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
import {
  CPI_SERIES_ID,
  PRICE_DATE,
  pricesOnDateRequest,
  securitiesRequest,
} from "../web/src/lib/server/breakeven";
import type { BondKind } from "../web/src/lib/breakeven/types";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";
/** Enough CPI months for any reference CPI on the price date and a chart. */
const CPI_FROM = "2023-01-01";

const b64 = (m: { serializeBinary(): Uint8Array }) =>
  Buffer.from(m.serializeBinary()).toString("base64");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const uuidOf = (s: { getUuid(): any } | undefined) =>
  UUID.fromUUIDProto(s?.getUuid())?.toString() ?? "";

export function securityLine(s: SecurityProtoT): string {
  const ids = s.getIdentifiersList();
  return JSON.stringify({
    id: (ids.find((i) => i.getIdentifierType() === IdentifierTypeProto.CUSIP) ?? ids[0])?.getIdentifierValue(),
    uuid: uuidOf(s),
    productType: s.getProductType(),
    maturity: localDateString(s.getBondDetails()?.getMaturityDate()) ?? null,
    asOf: iso(timestampMillis(s.getAsOf())),
    proto: b64(s),
  });
}

export function priceLine(p: PriceProtoT): string {
  return JSON.stringify({
    securityUuid: uuidOf(p.getSecurity()),
    asOf: iso(timestampMillis(p.getAsOf())),
    price: decimalString(p.getPrice()),
    proto: b64(p),
  });
}

function checkComplete(what: string, r: { getTruncated(): boolean; getErrorsOrWarnings(): any }) {
  const s = r.getErrorsOrWarnings();
  if (r.getTruncated() || s?.getErrorsList().length || s?.getWarningsList().length) {
    throw new Error(`${what}: the price search was cut short`);
  }
}

async function main() {
  const securitySearch = createSecuritySearch(LEDGER_ADDR);
  const priceSearch = createPriceSearch(PRICE_ADDR);
  mkdirSync(join(DATA, "prices"), { recursive: true });

  const securities: SecurityProtoT[] = [];
  const counts: Record<string, number> = {};
  for (const kind of ["TIPS", "NOTE", "BOND"] as BondKind[]) {
    const found = (await securitySearch(securitiesRequest(kind, PRICE_DATE))).flatMap((r) =>
      r.getSecurityResponseList()
    );
    found.sort((a, b) =>
      (localDateString(a.getBondDetails()?.getMaturityDate()) ?? "").localeCompare(
        localDateString(b.getBondDetails()?.getMaturityDate()) ?? ""
      )
    );
    counts[kind] = found.length;
    securities.push(...found);
  }
  const cpiFound = (
    await securitySearch(securitySearchRequest(CPI_SERIES_ID, IdentifierTypeProto.SERIES_ID))
  ).flatMap((r) => r.getSecurityResponseList());
  if (cpiFound.length !== 1) throw new Error(`CPI-U: expected 1 security, got ${cpiFound.length}`);
  securities.push(cpiFound[0]);

  // FedInvest prices on the price date, for the recorded bonds only.
  const wanted = new Set(securities.map(uuidOf));
  const dayResponses = await priceSearch(pricesOnDateRequest(PRICE_DATE));
  dayResponses.forEach((r) => checkComplete(PRICE_DATE, r));
  const dayAll = dayResponses.flatMap((r) => r.getPriceResponseList());
  const day = dayAll
    .filter((p) => wanted.has(uuidOf(p.getSecurity())))
    .sort((a, b) => uuidOf(a.getSecurity()).localeCompare(uuidOf(b.getSecurity())));
  const dayFile = `prices/fedinvest-${PRICE_DATE}.jsonl`;
  writeFileSync(join(DATA, dayFile), day.map(priceLine).join("\n") + "\n");

  // CPI-U NSA monthly levels.
  const cpiUuid = uuidOf(cpiFound[0]);
  const cpiResponses = await priceSearch(
    priceSearchRequest(
      securityIdFilter(cpiUuid),
      MAX_SEARCH_RESULTS,
      Math.ceil(Date.now() / 1000),
      Date.parse(`${CPI_FROM}T00:00:00Z`) / 1000
    )
  );
  cpiResponses.forEach((r) => checkComplete("CPI-U", r));
  const cpi = cpiResponses
    .flatMap((r) => r.getPriceResponseList())
    .sort((a, b) => timestampMillis(a.getAsOf()) - timestampMillis(b.getAsOf()));
  writeFileSync(join(DATA, "prices/CPI-U.jsonl"), cpi.map(priceLine).join("\n") + "\n");

  writeFileSync(join(DATA, "securities.jsonl"), securities.map(securityLine).join("\n") + "\n");
  const index = {
    recordedAt: new Date().toISOString(),
    recordedFrom: { securityService: LEDGER_ADDR, priceService: PRICE_ADDR },
    package: "@fintekkers/ledger-models",
    priceDate: PRICE_DATE,
    securities: { ...counts, CPI: 1 },
    prices: {
      [PRICE_DATE]: { file: dayFile, rows: day.length, liveRowsThatDay: dayAll.length },
      "CPI-U": {
        file: "prices/CPI-U.jsonl",
        securityUuid: cpiUuid,
        rows: cpi.length,
        first: { asOf: iso(timestampMillis(cpi[0].getAsOf())), price: decimalString(cpi[0].getPrice()) },
        last: {
          asOf: iso(timestampMillis(cpi[cpi.length - 1].getAsOf())),
          price: decimalString(cpi[cpi.length - 1].getPrice()),
        },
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
