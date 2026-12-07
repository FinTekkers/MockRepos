/**
 * MockRepos bond-ladder: data/ was copied from yield-curve (recorded by
 * this same script there, 7 Dec 2026); here it records only LADDER_DATE.
 * Re-running it rewrites securities.jsonl with the Treasuries priced that
 * day (yield-curve's copy also holds 2 priced only on 18 Nov).
 *
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where the
 * services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * It sends the page's own requests (the builders in
 * web/src/lib/server/grpc.ts) straight to ledger-service (Security.Search,
 * PRODUCT_TYPE TBILL / TREASURY_NOTE / TREASURY_BOND) and price-service
 * (Price.Search, every price on each curve date), with no broker and no API
 * key, and saves each kept message's bytes unchanged.
 *
 * Only what the curve can use is kept, so data/ stays small:
 * - data/securities.jsonl: the nominal Treasuries priced on at least one
 *   curve date (the live search also returns ~2,600 matured or unpriced
 *   ones, which the page would drop anyway);
 * - data/prices/<date>.jsonl: those securities' prices on that date (the
 *   live search also returns TIPS, FRNs, equities, FX and rate series).
 * - data/index.json: when and from where, plus counts.
 *
 * A truncated or warned price response stops the recording.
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
  PRODUCT_TYPES,
  createPriceSearch,
  createSecuritySearch,
  pricesOnDateRequest,
  productTypeSearchRequest,
  rejectIncomplete,
} from "../web/src/lib/server/grpc";
import { LADDER_DATE, priceDate, toTreasury } from "../web/src/lib/server/treasuries";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";

const b64 = (m: { serializeBinary(): Uint8Array }) =>
  Buffer.from(m.serializeBinary()).toString("base64");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const uuidOf = (u: Parameters<typeof UUID.fromUUIDProto>[0]) => UUID.fromUUIDProto(u)?.toString();

export function securityLine(s: SecurityProtoT): string {
  const t = toTreasury(s)!;
  return JSON.stringify({
    uuid: t.uuid,
    cusip: t.cusip,
    productType: s.getProductType(),
    coupon: t.coupon,
    issueDate: t.issueDate,
    maturityDate: t.maturityDate,
    proto: b64(s),
  });
}

export function priceLine(p: PriceProtoT): string {
  return JSON.stringify({
    uuid: uuidOf(p.getSecurity()?.getUuid()),
    asOf: iso(timestampMillis(p.getAsOf())),
    price: decimalString(p.getPrice()),
    proto: b64(p),
  });
}

async function main() {
  const securitySearch = createSecuritySearch(LEDGER_ADDR);
  const priceSearch = createPriceSearch(PRICE_ADDR);

  const securities = new Map<string, SecurityProtoT>();
  const liveCounts: Record<string, number> = {};
  for (const type of PRODUCT_TYPES) {
    const found = (await securitySearch(productTypeSearchRequest(type))).flatMap((r) =>
      r.getSecurityResponseList()
    );
    liveCounts[type] = found.length;
    for (const s of found) if (toTreasury(s)) securities.set(uuidOf(s.getUuid())!, s);
  }

  const priced = new Set<string>();
  const index: Record<string, any> = {
    recordedAt: new Date().toISOString(),
    recordedFrom: { securityService: LEDGER_ADDR, priceService: PRICE_ADDR },
    package: "@fintekkers/ledger-models",
    liveSecuritySearch: liveCounts,
    dates: {},
  };
  mkdirSync(join(DATA, "prices"), { recursive: true });
  for (const date of [LADDER_DATE]) {
    const responses = await priceSearch(pricesOnDateRequest(date));
    responses.forEach(rejectIncomplete);
    const all = responses.flatMap((r) => r.getPriceResponseList());
    const kept = all
      .filter((p) => securities.has(uuidOf(p.getSecurity()?.getUuid()) ?? "") && priceDate(p) === date)
      .sort((a, b) =>
        (uuidOf(a.getSecurity()?.getUuid()) ?? "").localeCompare(uuidOf(b.getSecurity()?.getUuid()) ?? "")
      );
    if (!kept.length) throw new Error(`${date}: no Treasury prices`);
    for (const p of kept) priced.add(uuidOf(p.getSecurity()?.getUuid())!);
    const file = `prices/${date}.jsonl`;
    writeFileSync(join(DATA, file), kept.map(priceLine).join("\n") + "\n");
    index.dates[date] = { file, livePrices: all.length, rows: kept.length };
    console.log(`${date}: ${all.length} prices live, ${kept.length} Treasury prices kept`);
  }

  const lines = [...securities.values()]
    .filter((s) => priced.has(uuidOf(s.getUuid())!))
    .sort((a, b) => toTreasury(a)!.maturityDate.localeCompare(toTreasury(b)!.maturityDate))
    .map(securityLine);
  writeFileSync(join(DATA, "securities.jsonl"), lines.join("\n") + "\n");
  index.securities = { file: "securities.jsonl", rows: lines.length };
  writeFileSync(join(DATA, "index.json"), JSON.stringify(index, null, 2) + "\n");
  console.log(`securities: ${JSON.stringify(liveCounts)} live, ${lines.length} kept`);
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
