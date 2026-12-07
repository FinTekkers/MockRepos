/**
 * Writes data/series.json: a SYNTHETIC company ("Example Corp", EXMP), its
 * invented corporate actions and an invented daily price series with the
 * actions' jumps built in. None of it is market data. It is deterministic
 * (seeded), so re-running gives the same file; a test checks that.
 *
 *   npm run generate
 *
 * The raw series: trading days are Monday to Friday, 2 Jan 2024 to
 * 31 Dec 2025 (no exchange holidays). Each close is the previous close,
 * minus any distribution going ex that day and divided by any split ratio,
 * times a lognormal daily move (drift 0.03 %, volatility 1.5 %), rounded
 * to the cent. Volume is lognormal around 2 million shares, scaled by the
 * splits so far (more, smaller shares after a forward split).
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Action, Bar } from "../web/src/lib/ca/types";

export const SECURITY = {
  ticker: "EXMP",
  name: "Example Corp",
  note: "SYNTHETIC: an invented company, invented corporate actions and an invented price series (scripts/generate.ts). Not market data.",
};

export const ACTIONS: Action[] = [
  { kind: "cash", exDate: "2024-03-14", recordDate: "2024-03-15", payDate: "2024-03-29", amount: 0.45 },
  { kind: "cash", exDate: "2024-06-13", recordDate: "2024-06-14", payDate: "2024-06-28", amount: 0.45 },
  { kind: "split", exDate: "2024-07-15", ratio: 3 },
  { kind: "cash", exDate: "2024-09-12", recordDate: "2024-09-13", payDate: "2024-09-27", amount: 0.15 },
  { kind: "cash", exDate: "2024-12-12", recordDate: "2024-12-13", payDate: "2024-12-27", amount: 0.15 },
  { kind: "special", exDate: "2024-12-20", recordDate: "2024-12-23", payDate: "2025-01-10", amount: 2.0 },
  { kind: "cash", exDate: "2025-03-13", recordDate: "2025-03-14", payDate: "2025-03-28", amount: 0.15 },
  { kind: "spinoff", exDate: "2025-05-01", payDate: "2025-05-01", ratio: 0.2, spinTicker: "SPNC", spinPrice: 18.0 },
  { kind: "cash", exDate: "2025-06-12", recordDate: "2025-06-13", payDate: "2025-06-27", amount: 0.15 },
  { kind: "split", exDate: "2025-09-02", ratio: 0.25 },
  { kind: "cash", exDate: "2025-09-11", recordDate: "2025-09-12", payDate: "2025-09-26", amount: 0.6 },
  { kind: "cash", exDate: "2025-12-11", recordDate: "2025-12-12", payDate: "2025-12-26", amount: 0.6 },
];

export const FIRST = "2024-01-02";
export const LAST = "2025-12-31";
const START_PRICE = 120;
const SEED = 20241207;

/** mulberry32: a small, well-known seeded PRNG. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal by Box-Muller. */
function normal(u: () => number): () => number {
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

export function tradingDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

const cents = (x: number) => Math.round(x * 100) / 100;

export function generate(): { security: typeof SECURITY; actions: Action[]; bars: Bar[] } {
  const days = tradingDays(FIRST, LAST);
  const daySet = new Set(days);
  for (const a of ACTIONS) if (!daySet.has(a.exDate)) throw new Error(`${a.exDate} is not a trading day`);
  const z = normal(rng(SEED));
  const bars: Bar[] = [];
  let close = START_PRICE;
  let splitSoFar = 1;
  for (const [i, date] of days.entries()) {
    let base = close;
    if (i > 0) {
      for (const a of ACTIONS.filter((x) => x.exDate === date)) {
        if (a.kind === "split") {
          base /= a.ratio;
          splitSoFar *= a.ratio;
        } else if (a.kind === "spinoff") base -= a.ratio * a.spinPrice;
        else base -= a.amount;
      }
    }
    close = i === 0 ? START_PRICE : cents(base * Math.exp(0.0003 + 0.015 * z()));
    const volume = Math.round(2_000_000 * splitSoFar * Math.exp(0.35 * z()) / 100) * 100;
    bars.push({ date, close, volume });
  }
  return { security: SECURITY, actions: ACTIONS, bars };
}

export function serialise(data: ReturnType<typeof generate>): string {
  const { bars, ...head } = data;
  // One bar per line keeps diffs readable.
  return (
    JSON.stringify({ ...head, bars: "__BARS__" }, null, 2).replace(
      '"__BARS__"',
      "[\n" + bars.map((b) => "    " + JSON.stringify(b)).join(",\n") + "\n  ]"
    ) + "\n"
  );
}

export const SERIES_FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "series.json");

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const data = generate();
  writeFileSync(SERIES_FILE, serialise(data));
  console.log(`${SERIES_FILE}: ${data.bars.length} bars, ${data.actions.length} actions`);
}
