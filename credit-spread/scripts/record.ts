/**
 * Records data/ from the live FinTekkers services. Not needed to run the
 * project: data/ is committed. Run it only on the FinTekkers box, where the
 * services listen on loopback with no auth:
 *
 *   LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
 *
 * MockRepos credit-spread: adapted from yield-curve's recorder. It sends the
 * page's own requests (web/src/lib/server/grpc.ts) straight to
 * ledger-service and price-service, with no broker and no key, and saves
 * each kept message's bytes unchanged:
 *
 * - the bond (Security.Search IDENTIFIER = ISIN) and its iFAST closes
 *   (Price.Search SECURITY_ID over the history window), all kept;
 * - the Treasuries (Security.Search PRODUCT_TYPE ×3) and every price on each
 *   bond close date (Price.Search, one call per date). Of those, only the
 *   13 benchmarks the page selects that day are kept (all Treasury prices
 *   on a day without a full set) (yield-curve's
 *   select.ts, run here on the full live set), so data/ stays small. Run
 *   on the kept rows, the same selection picks the same benchmarks (a test
 *   checks the count per date).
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
  isinSearchRequest,
  pricesOnDateRequest,
  productTypeSearchRequest,
  rejectIncomplete,
  securityPricesRequest,
} from "../web/src/lib/server/grpc";
import {
  BOND_ISIN,
  HISTORY_FROM,
  HISTORY_TO,
  priceDate,
  toCorporateBond,
  toTreasury,
} from "../web/src/lib/server/spreads";
import { pricedOn, selectBenchmarks } from "../web/src/lib/curve/select";
import { BENCHMARK_COUNT } from "../web/src/lib/spread/spread";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "data");
const LEDGER_ADDR = process.env.LEDGER_ADDR ?? "127.0.0.1:8082";
const PRICE_ADDR = process.env.PRICE_ADDR ?? "127.0.0.1:8083";

const b64 = (m: { serializeBinary(): Uint8Array }) => Buffer.from(m.serializeBinary()).toString("base64");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const uuidOf = (u: Parameters<typeof UUID.fromUUIDProto>[0]) => UUID.fromUUIDProto(u)?.toString();

export function securityLine(s: SecurityProtoT): string {
  const t = toTreasury(s);
  if (t) {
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
  const c = toCorporateBond(s)!;
  return JSON.stringify({
    uuid: c.uuid,
    isin: c.isin,
    productType: s.getProductType(),
    coupon: c.coupon,
    issueDate: c.datedDate,
    maturityDate: c.maturityDate,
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

  // The bond and its closes.
  const bondProtos = (await securitySearch(isinSearchRequest(BOND_ISIN))).flatMap((r) => r.getSecurityResponseList());
  const bondProto = bondProtos.find((s) => toCorporateBond(s));
  if (!bondProto) throw new Error(`No corporate bond for ${BOND_ISIN}`);
  const bond = toCorporateBond(bondProto)!;
  const closeResponses = await priceSearch(securityPricesRequest(bond.uuid, HISTORY_FROM, HISTORY_TO));
  closeResponses.forEach(rejectIncomplete);
  const closes = closeResponses
    .flatMap((r) => r.getPriceResponseList())
    .sort((a, b) => timestampMillis(a.getAsOf()) - timestampMillis(b.getAsOf()));
  if (!closes.length) throw new Error("No bond closes");

  // Treasuries.
  const treasuries = new Map<string, SecurityProtoT>();
  const liveCounts: Record<string, number> = {};
  for (const type of PRODUCT_TYPES) {
    const found = (await securitySearch(productTypeSearchRequest(type))).flatMap((r) => r.getSecurityResponseList());
    liveCounts[type] = found.length;
    for (const s of found) if (toTreasury(s)) treasuries.set(uuidOf(s.getUuid())!, s);
  }
  const plain = [...treasuries.values()].map((s) => toTreasury(s)!);

  const used = new Set<string>();
  const kept: PriceProtoT[] = [];
  const perDate: Record<string, { livePrices: number; treasuryPrices: number; kept: number }> = {};
  const dates = [...new Set(closes.map(priceDate))];
  for (const date of dates) {
    const responses = await priceSearch(pricesOnDateRequest(date));
    responses.forEach(rejectIncomplete);
    const all = responses.flatMap((r) => r.getPriceResponseList());
    const tsy = all.filter((p) => treasuries.has(uuidOf(p.getSecurity()?.getUuid()) ?? "") && priceDate(p) === date);
    const quotes = tsy.map((p) => ({
      uuid: uuidOf(p.getSecurity()?.getUuid())!,
      price: Number(decimalString(p.getPrice())),
    }));
    const bench = new Set(selectBenchmarks(pricedOn(plain, quotes, date), date).map((b) => b.security.uuid));
    // A full set is 13 benchmarks; on a partial day (11 Nov: 2 Treasury
    // prices) keep every Treasury price, so the page's skip rule sees it.
    const keep = bench.size >= BENCHMARK_COUNT ? tsy.filter((p) => bench.has(uuidOf(p.getSecurity()?.getUuid())!)) : tsy;
    for (const p of keep) used.add(uuidOf(p.getSecurity()?.getUuid())!);
    kept.push(...keep);
    perDate[date] = { livePrices: all.length, treasuryPrices: tsy.length, kept: keep.length };
    console.log(`${date}: ${all.length} live, ${tsy.length} Treasury, ${keep.length} benchmark prices kept`);
  }

  mkdirSync(join(DATA, "prices"), { recursive: true });
  writeFileSync(join(DATA, "prices", "bond.jsonl"), closes.map(priceLine).join("\n") + "\n");
  const sortKey = (p: PriceProtoT) => `${iso(timestampMillis(p.getAsOf()))} ${uuidOf(p.getSecurity()?.getUuid())}`;
  kept.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  writeFileSync(join(DATA, "prices", "treasuries.jsonl"), kept.map(priceLine).join("\n") + "\n");

  const tsyLines = [...treasuries.values()]
    .filter((s) => used.has(uuidOf(s.getUuid())!))
    .sort((a, b) => toTreasury(a)!.maturityDate.localeCompare(toTreasury(b)!.maturityDate));
  const lines = [bondProto, ...tsyLines].map(securityLine);
  writeFileSync(join(DATA, "securities.jsonl"), lines.join("\n") + "\n");

  const index = {
    recordedAt: new Date().toISOString(),
    recordedFrom: { securityService: LEDGER_ADDR, priceService: PRICE_ADDR },
    package: "@fintekkers/ledger-models",
    bond: { isin: BOND_ISIN, uuid: bond.uuid, window: [HISTORY_FROM, HISTORY_TO], closes: closes.length },
    liveSecuritySearch: liveCounts,
    securities: { file: "securities.jsonl", rows: lines.length, treasuries: tsyLines.length },
    prices: { bond: "prices/bond.jsonl", treasuries: "prices/treasuries.jsonl", treasuryRows: kept.length },
    dates: perDate,
  };
  writeFileSync(join(DATA, "index.json"), JSON.stringify(index, null, 2) + "\n");
  console.log(`bond closes ${closes.length}; Treasuries kept ${tsyLines.length}; Treasury prices kept ${kept.length}`);
  process.exit(0);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
