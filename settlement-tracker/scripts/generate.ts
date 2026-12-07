/**
 * Writes data/trades.json: SYNTHETIC trades for the settlement tracker.
 * Not needed to run the project: the file is committed, and
 * tests/data.test.ts checks this script still produces it byte for byte.
 *
 *   npm run generate
 *
 * Nothing here is market or client data. A seeded PRNG (mulberry32; the
 * seed was chosen from a short scan so that today's settlements show a mix
 * of statuses) picks,
 * for every US business day from 2 Nov to 7 Dec 2026 (the as-of date),
 * two to four trades: a security from the small universe below, a side, a
 * size, a price within ±1% of the security's reference price, a fictional
 * counterparty (CP-ALPHA …) and, for one trade in ten, a T+2 cycle. Then a
 * lifecycle, by where the expected settle date falls:
 * - before the as-of date: 86% settled on time, 8% settled one to three
 *   business days late (still open if that is after the as-of date), the
 *   rest open fails with a reason;
 * - on the as-of date: 40% settled already, 40% matched, 20% pending;
 * - after it: 60% matched, 40% pending.
 * If an ageing bucket (1, 2–5, 6–10, >10 business days) has no open fail,
 * one fail of that age is added, so the page always shows every bucket.
 *
 * The reference prices are real: the last FinTekkers closes recorded by
 * trade-blotter/ (Treasuries 25 Nov 2026, ETFs 4 Dec 2026) and, read with
 * Price.Search on 7 Dec 2026, AAPL (4 Dec) and the CoreWeave 9.25% 2030
 * bond (27 Nov). They only size the synthetic trades.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { addBusinessDays, addDays, businessDaysBetween, isBusinessDay } from "../web/src/lib/settlement/calendar";
import { expectedSettleDate, type AssetClass, type Trade } from "../web/src/lib/settlement/tracker";

export const AS_OF = "2026-12-07";
export const FIRST_TRADE_DATE = "2026-11-02";
export const SEED = 20261221;

export const UNIVERSE: {
  identifier: string;
  description: string;
  assetClass: AssetClass;
  referencePrice: number;
  priceDate: string;
}[] = [
  { identifier: "91282CRU7", description: "UST 4.625% 2028-10-31", assetClass: "GOVT_BOND", referencePrice: 100.03125, priceDate: "2026-11-25" },
  { identifier: "91282CRT0", description: "UST 4.75% 2031-10-31", assetClass: "GOVT_BOND", referencePrice: 100.5625, priceDate: "2026-11-25" },
  { identifier: "91282CRX1", description: "UST 5% 2036-11-15", assetClass: "GOVT_BOND", referencePrice: 101.4375, priceDate: "2026-11-25" },
  { identifier: "912810UY2", description: "UST 5.375% 2056-11-15", assetClass: "GOVT_BOND", referencePrice: 102.375, priceDate: "2026-11-25" },
  { identifier: "USU2069EAA83", description: "CoreWeave 9.25% 2030", assetClass: "CORP_BOND", referencePrice: 79.027, priceDate: "2026-11-27" },
  { identifier: "SPY", description: "SPDR S&P 500 ETF Trust", assetClass: "EQUITY", referencePrice: 728.080017, priceDate: "2026-12-04" },
  { identifier: "XLK", description: "Technology Select Sector SPDR Fund", assetClass: "EQUITY", referencePrice: 160.809998, priceDate: "2026-12-04" },
  { identifier: "AAPL", description: "Apple Inc.", assetClass: "EQUITY", referencePrice: 345.869995, priceDate: "2026-12-04" },
];

export const COUNTERPARTIES = ["CP-ALPHA", "CP-BRAVO", "CP-CHARLIE", "CP-DELTA"];

const FAIL_REASONS = [
  "Counterparty short of securities",
  "SSI mismatch",
  "Unmatched: price differs",
  "Insufficient cash at settlement",
  "Late affirmation",
];

/** mulberry32: a small, well-known seeded PRNG; [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round = (x: number, dp: number) => Number(x.toFixed(dp));

export function buildTrades(seed = SEED): Trade[] {
  const rnd = mulberry32(seed);
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const trades: Trade[] = [];
  let n = 0;

  const make = (tradeDate: string): Trade => {
    const sec = pick(UNIVERSE);
    const bond = sec.assetClass !== "EQUITY";
    const t: Trade = {
      id: `ST-${String(++n).padStart(4, "0")}`,
      tradeDate,
      side: rnd() < 0.5 ? "BUY" : "SELL",
      identifier: sec.identifier,
      description: sec.description,
      assetClass: sec.assetClass,
      quantity: bond ? int(1, 50) * 100_000 : int(1, 50) * 100,
      price: round(sec.referencePrice * (1 + (rnd() - 0.5) * 0.02), bond ? 5 : 2),
      counterparty: pick(COUNTERPARTIES),
      matched: false,
      settledOn: null,
    };
    if (rnd() < 0.1) t.settlementCycle = 2;
    return t;
  };

  const lifecycle = (t: Trade) => {
    const expected = expectedSettleDate(t);
    const r = rnd();
    if (expected < AS_OF) {
      t.matched = true;
      if (r < 0.86) t.settledOn = expected;
      else if (r < 0.94) {
        const late = addBusinessDays(expected, int(1, 3));
        if (late <= AS_OF) t.settledOn = late;
        else t.failReason = pick(FAIL_REASONS);
      } else {
        t.failReason = pick(FAIL_REASONS);
        if (t.failReason.startsWith("Unmatched")) t.matched = false;
      }
    } else if (expected === AS_OF) {
      if (r < 0.4) {
        t.matched = true;
        t.settledOn = AS_OF;
      } else t.matched = r < 0.8;
    } else t.matched = r < 0.6;
  };

  for (let d = FIRST_TRADE_DATE; d <= AS_OF; d = addDays(d, 1)) {
    if (!isBusinessDay(d)) continue;
    for (let k = int(2, 4); k > 0; k--) {
      const t = make(d);
      lifecycle(t);
      trades.push(t);
    }
  }

  // Every ageing bucket gets at least one open fail.
  const ages: [number, number, number][] = [
    [1, 1, 1],
    [2, 5, 3],
    [6, 10, 8],
    [11, Infinity, 14],
  ];
  for (const [lo, hi, target] of ages) {
    const has = trades.some((t) => {
      if (t.settledOn !== null) return false;
      const age = businessDaysBetween(expectedSettleDate(t), AS_OF);
      return age >= lo && age <= hi;
    });
    if (has) continue;
    // The trade date whose T+1 settle date is `target` business days before the as-of date.
    let td = AS_OF;
    while (businessDaysBetween(expectedSettleDate({ tradeDate: td, assetClass: "GOVT_BOND" }), AS_OF) < target) {
      td = addDays(td, -1);
    }
    const t = make(td);
    delete t.settlementCycle;
    t.matched = true;
    t.failReason = pick(FAIL_REASONS.filter((x) => !x.startsWith("Unmatched")));
    trades.push(t);
  }
  return trades;
}

export function tradesFile(): string {
  return (
    JSON.stringify(
      {
        about:
          "SYNTHETIC trades, generated by scripts/generate.ts (seeded, deterministic). Not market or client data. Reference prices (used only to size trades) are recorded FinTekkers closes; counterparties are fictional.",
        asOf: AS_OF,
        seed: SEED,
        referencePrices: UNIVERSE.map(({ identifier, referencePrice, priceDate }) => ({ identifier, referencePrice, priceDate })),
        trades: buildTrades(),
      },
      null,
      1
    ) + "\n"
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "trades.json");
  writeFileSync(out, tradesFile());
  console.log(`wrote ${out}`);
}
