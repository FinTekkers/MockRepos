/**
 * ETF look-through: what an account really owns once each fund it holds is
 * replaced by the fund's published holdings. Plain functions over plain
 * data; no I/O. The server load (src/lib/server/lookthrough.ts) feeds them
 * SSGA's SPY holdings from data/ and closes read over gRPC.
 *
 * Method (deliberately simple):
 * - A fund position's value V is split over its holdings: name i gets
 *   V × w_i, with w_i the published weight (a fraction). Direct positions
 *   are added on top. A fund's published weights need not sum to 1 (SSGA's
 *   SPY file sums to ~99.9 %); the rest goes to one "unallocated" line, so
 *   the exposures always add up to the account's value.
 * - Shares are taken at face value: no FX, no derivatives, no fund-of-fund
 *   recursion, no stale-holdings adjustment for price moves since the
 *   holdings date.
 *
 * Extend here:
 * - drift holdings to the valuation date (w_i × P_i(t)/P_i(t0), renormalised);
 * - several funds and nested funds (recursive look-through);
 * - map share classes to one issuer (GOOGL + GOOG → Alphabet);
 * - a licensed sector/industry classification instead of the illustrative one;
 * - active share vs a benchmark, factor exposures, liquidity (days to trade).
 */
import type {
  ChangeKind,
  Concentration,
  Exposure,
  Holding,
  Overlap,
  Position,
  SectorExposure,
  Snapshot,
  ValuedPosition,
  WeightChange,
  WeightChanges,
} from "./types";

/** The line that takes a fund's weights short of 100 %. */
export const UNALLOCATED = "UNALLOCATED";
/** Tickers that are not securities, left out of concentration figures. */
export const NON_SECURITIES = new Set(["CASH", UNALLOCATED]);

/** Each position at its price. Throws when a price is missing or not positive. */
export function valuePositions(positions: Position[], prices: Record<string, number>): ValuedPosition[] {
  return positions.map((p) => {
    const price = prices[p.ticker];
    if (!(price > 0)) throw new Error(`no price for ${p.ticker}`);
    return { ...p, price, value: p.quantity * price };
  });
}

/** Name and sector for a ticker, from any snapshot that holds it. */
export function securityInfo(snapshots: Snapshot[]): Map<string, { name: string; sector: string }> {
  const info = new Map<string, { name: string; sector: string }>();
  for (const s of snapshots) for (const h of s.holdings) if (!info.has(h.ticker)) info.set(h.ticker, { name: h.name, sector: h.sector });
  return info;
}

/**
 * Look-through exposures, largest first. `funds` maps a fund ticker to its
 * holdings; a position in one of those tickers is split over the holdings,
 * every other position is direct. `info` names direct-only tickers.
 */
export function lookThrough(
  positions: ValuedPosition[],
  funds: Record<string, Snapshot>,
  info: Map<string, { name: string; sector: string }> = securityInfo(Object.values(funds))
): Exposure[] {
  const rows = new Map<string, Exposure>();
  const row = (ticker: string, name: string, sector: string) => {
    let r = rows.get(ticker);
    if (!r) rows.set(ticker, (r = { ticker, name, sector, direct: 0, viaFunds: 0, total: 0, share: 0 }));
    return r;
  };
  for (const p of positions) {
    const fund = funds[p.ticker];
    if (!fund) {
      const i = info.get(p.ticker);
      row(p.ticker, i?.name ?? p.ticker, i?.sector ?? "Unclassified").direct += p.value;
      continue;
    }
    let allocated = 0;
    for (const h of fund.holdings) {
      row(h.ticker, h.name, h.sector).viaFunds += p.value * h.weight;
      allocated += h.weight;
    }
    if (Math.abs(1 - allocated) > 1e-12) {
      row(UNALLOCATED, "Unallocated fund weight", "Unallocated").viaFunds += p.value * (1 - allocated);
    }
  }
  const total = positions.reduce((s, p) => s + p.value, 0);
  const out = [...rows.values()];
  for (const r of out) {
    r.total = r.direct + r.viaFunds;
    r.share = total ? r.total / total : 0;
  }
  return out.sort((a, b) => b.total - a.total || a.ticker.localeCompare(b.ticker));
}

/** Exposure summed by sector, largest first. */
export function sectorBreakdown(exposures: Exposure[]): SectorExposure[] {
  const by = new Map<string, number>();
  for (const e of exposures) by.set(e.sector, (by.get(e.sector) ?? 0) + e.total);
  const total = exposures.reduce((s, e) => s + e.total, 0);
  return [...by]
    .map(([sector, value]) => ({ sector, value, share: total ? value / total : 0 }))
    .sort((a, b) => b.value - a.value);
}

/** The top `n` securities' share of the account, and the HHI over all of
 * them (cash and the unallocated line are not securities). */
export function concentration(exposures: Exposure[], n = 10): Concentration {
  const securities = exposures.filter((e) => !NON_SECURITIES.has(e.ticker)).sort((a, b) => b.total - a.total);
  const top = securities.slice(0, n);
  const hhi = securities.reduce((s, e) => s + e.share * e.share, 0);
  return { n, top, share: top.reduce((s, e) => s + e.share, 0), hhi, effectiveN: hhi ? 1 / hhi : 0 };
}

/** How the account's direct holdings overlap one fund it holds. */
export function overlapWithFund(exposures: Exposure[], fund: Snapshot): Overlap {
  const fundWeight = new Map(fund.holdings.map((h) => [h.ticker, h.weight]));
  const lines = exposures
    .filter((e) => e.direct > 0 && fundWeight.has(e.ticker))
    .map((e) => {
      const fw = fundWeight.get(e.ticker)!;
      return {
        ticker: e.ticker,
        name: e.name,
        direct: e.direct,
        viaFund: e.viaFunds,
        total: e.total,
        accountWeight: e.share,
        fundWeight: fw,
        active: e.share - fw,
      };
    });
  let overlap = 0;
  for (const e of exposures) {
    if (NON_SECURITIES.has(e.ticker)) continue;
    const fw = fundWeight.get(e.ticker);
    if (fw !== undefined) overlap += Math.min(e.share, fw);
  }
  return { fund: fund.fund, lines, overlap, doubledUp: lines.reduce((s, l) => s + l.direct, 0) };
}

/** A held name's share count "changed" when it moved more than this, after
 * taking out the fund-wide creation/redemption ratio (0.1 %). */
export const SHARES_TOLERANCE = 0.001;

function median(xs: number[]): number {
  if (!xs.length) return 1;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Weight changes between two snapshots of one fund, largest |Δ| first.
 *
 * Creations and redemptions scale every share count by about the same
 * ratio, so a name only counts as "shares changed" (an index or corporate
 * event) when its own ratio differs from the median ratio by more than
 * SHARES_TOLERANCE. Every other held name's weight moved with its price.
 */
export function weightChanges(a: Snapshot, b: Snapshot, tolerance = SHARES_TOLERANCE): WeightChanges {
  const before = new Map(a.holdings.map((h) => [h.ticker, h]));
  const after = new Map(b.holdings.map((h) => [h.ticker, h]));
  const both = [...before.keys()].filter((t) => after.has(t) && before.get(t)!.shares > 0);
  const fundFlow = median(both.map((t) => after.get(t)!.shares / before.get(t)!.shares));
  const kindOf = (x: Holding | undefined, y: Holding | undefined): ChangeKind => {
    if (!x) return "added";
    if (!y) return "removed";
    if (x.shares <= 0) return y.shares > 0 ? "shares changed" : "price drift";
    return Math.abs(y.shares / x.shares / fundFlow - 1) > tolerance ? "shares changed" : "price drift";
  };
  const changes: WeightChange[] = [];
  for (const t of new Set([...before.keys(), ...after.keys()])) {
    const x = before.get(t);
    const y = after.get(t);
    const wb = x?.weight ?? 0;
    const wa = y?.weight ?? 0;
    changes.push({
      ticker: t,
      name: (y ?? x)!.name,
      before: wb,
      after: wa,
      deltaBp: (wa - wb) * 10_000,
      sharesBefore: x?.shares ?? 0,
      sharesAfter: y?.shares ?? 0,
      kind: kindOf(x, y),
    });
  }
  changes.sort((p, q) => Math.abs(q.deltaBp) - Math.abs(p.deltaBp) || p.ticker.localeCompare(q.ticker));
  return {
    from: a.asOf,
    to: b.asOf,
    changes,
    added: changes.filter((c) => c.kind === "added").map((c) => c.ticker).sort(),
    removed: changes.filter((c) => c.kind === "removed").map((c) => c.ticker).sort(),
    sharesChanged: changes.filter((c) => c.kind === "shares changed").length,
    fundFlow,
    turnover: changes.reduce((s, c) => s + Math.abs(c.after - c.before), 0) / 2,
  };
}
