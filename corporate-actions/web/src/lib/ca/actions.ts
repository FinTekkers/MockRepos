/**
 * Corporate actions on a price series: backward adjustment factors,
 * adjusted prices and volumes, a total-return index, and what a holding is
 * entitled to. Plain functions over plain data; no I/O.
 *
 * Backward adjustment: the latest prices stay as traded and every earlier
 * price is scaled so that the series has no jump on an ex-date.
 * - Split with ratio r (new shares per old): price factor 1/r, volume
 *   factor r.
 * - Cash or special dividend D: price factor 1 − D / C, where C is the raw
 *   close on the trading day before the ex-date. Volume is unchanged.
 * - Spin-off of k new shares per share, worth S each on the ex-date: price
 *   factor 1 − k·S / C (the distributed value treated like a dividend).
 * - The factor for a date t is the product of the factors of every action
 *   with ex-date after t. Actions on the same ex-date multiply.
 *
 * Total return index: dividends (and spin-off value) reinvested at the
 * ex-date close, so the day's growth is (P_t·r + D + k·S) / P_{t−1}. This
 * differs slightly from the adjusted-close return P_t / (P_{t−1} − D) on
 * dividend days (the factor method compounds the dividend at the previous
 * close); the page shows both.
 *
 * Extend here:
 * - rights issues (factor from the theoretical ex-rights price), stock
 *   dividends (a split with ratio 1 + pct), mergers and ticker changes;
 * - withholding tax on dividends; DRIP at the pay-date price;
 * - the spin-off factor as P_ex / (P_ex + k·S) (some vendors' choice);
 * - forward adjustment (keep the first price, scale later ones);
 * - adjusting cost basis across the spin-off (allocation by value).
 */
import type {
  Action,
  AdjustedBar,
  Bar,
  Entitlement,
  FactorRow,
  Holding,
  IndexPoint,
} from "./types";

/** The raw close on the last trading day before `date`. */
export function previousClose(bars: Bar[], date: string): number {
  let close: number | undefined;
  for (const b of bars) {
    if (b.date >= date) break;
    close = b.close;
  }
  if (close === undefined) throw new Error(`no close before ${date}`);
  return close;
}

/** "3-for-1", "1-for-4". */
export function splitLabel(ratio: number): string {
  return ratio >= 1 ? `${trim(ratio)}-for-1` : `1-for-${trim(1 / ratio)}`;
}

const trim = (x: number) => String(Number(x.toFixed(6)));

export function describe(a: Action): string {
  switch (a.kind) {
    case "cash":
      return `Cash dividend $${a.amount.toFixed(2)}`;
    case "special":
      return `Special dividend $${a.amount.toFixed(2)}`;
    case "split":
      return a.ratio >= 1 ? `${splitLabel(a.ratio)} split` : `${splitLabel(a.ratio)} reverse split`;
    case "spinoff":
      return `Spin-off: ${trim(a.ratio)} ${a.spinTicker} per share at $${a.spinPrice.toFixed(2)}`;
  }
}

/** One action's price and volume factors, given the previous raw close. */
export function eventFactor(a: Action, prevClose: number): { priceFactor: number; volumeFactor: number } {
  if (!(prevClose > 0)) throw new Error(`previous close must be positive, got ${prevClose}`);
  switch (a.kind) {
    case "split":
      if (!(a.ratio > 0)) throw new Error(`split ratio must be positive, got ${a.ratio}`);
      return { priceFactor: 1 / a.ratio, volumeFactor: a.ratio };
    case "cash":
    case "special":
      return { priceFactor: dividendFactor(a.amount, prevClose), volumeFactor: 1 };
    case "spinoff":
      return { priceFactor: dividendFactor(a.ratio * a.spinPrice, prevClose), volumeFactor: 1 };
  }
}

function dividendFactor(value: number, prevClose: number): number {
  if (value < 0 || value >= prevClose) throw new Error(`distribution ${value} must be in [0, ${prevClose})`);
  return 1 - value / prevClose;
}

const byExDate = (actions: Action[]) => [...actions].sort((a, b) => a.exDate.localeCompare(b.exDate));

/** Every action's factors, oldest first, with the cumulative factor that
 * applies to the day before its ex-date. */
export function factorTable(bars: Bar[], actions: Action[]): FactorRow[] {
  const rows: FactorRow[] = byExDate(actions).map((a) => {
    const prevClose = previousClose(bars, a.exDate);
    const f = eventFactor(a, prevClose);
    return { exDate: a.exDate, kind: a.kind, description: describe(a), prevClose, ...f, cumulative: 1, cumulativeVolume: 1 };
  });
  let c = 1;
  let v = 1;
  for (let i = rows.length - 1; i >= 0; i--) {
    c *= rows[i].priceFactor;
    v *= rows[i].volumeFactor;
    rows[i].cumulative = c;
    rows[i].cumulativeVolume = v;
  }
  return rows;
}

/** Each bar with its cumulative factors and adjusted close and volume. */
export function adjustSeries(bars: Bar[], actions: Action[]): AdjustedBar[] {
  const rows = factorTable(bars, actions);
  let i = 0; // the first action with exDate > bar.date
  return bars.map((b) => {
    while (i < rows.length && rows[i].exDate <= b.date) i++;
    const factor = i < rows.length ? rows[i].cumulative : 1;
    const volumeFactor = i < rows.length ? rows[i].cumulativeVolume : 1;
    return { ...b, factor, volumeFactor, adjClose: b.close * factor, adjVolume: b.volume * volumeFactor };
  });
}

/** Total return index, `base` on the first bar: splits restate the share
 * count; dividends and spin-off value are reinvested at the ex-date close. */
export function totalReturnIndex(bars: Bar[], actions: Action[], base = 100): IndexPoint[] {
  const onDate = new Map<string, Action[]>();
  for (const a of actions) onDate.set(a.exDate, [...(onDate.get(a.exDate) ?? []), a]);
  const out: IndexPoint[] = [];
  let value = base;
  bars.forEach((b, j) => {
    if (j > 0) {
      let ratio = 1;
      let cash = 0;
      for (const a of onDate.get(b.date) ?? []) {
        if (a.kind === "split") ratio *= a.ratio;
        else if (a.kind === "spinoff") cash += a.ratio * a.spinPrice;
        else cash += a.amount;
      }
      // Cash is per pre-split share; the close is per post-split share.
      value *= (b.close * ratio + cash) / bars[j - 1].close;
    }
    out.push({ date: b.date, value });
  });
  return out;
}

/**
 * What `holding` receives from each action after its purchase date: the
 * share count changes on the ex-date; cash dividends are fixed on the
 * ex-date (shares held at the previous close) and credited on the pay
 * date; spin-off shares arrive on the pay date. Fractional shares from a
 * split or spin-off are paid as cash in lieu at the ex-date close (split)
 * or the spin-off price, on the ex-date or pay date.
 */
export function entitlements(bars: Bar[], actions: Action[], holding: Holding): Entitlement[] {
  const closeOn = new Map(bars.map((b) => [b.date, b.close]));
  const out: Entitlement[] = [];
  let shares = holding.shares;
  for (const a of byExDate(actions)) {
    if (a.exDate <= holding.from) continue;
    const description = describe(a);
    if (a.kind === "split") {
      const exact = shares * a.ratio;
      const whole = Math.floor(exact + 1e-9);
      const close = closeOn.get(a.exDate);
      const fraction = exact - whole;
      if (fraction > 1e-9 && close === undefined) throw new Error(`no close on ${a.exDate} for cash in lieu`);
      out.push({
        date: a.exDate,
        event: "ex",
        kind: a.kind,
        description,
        sharesBefore: shares,
        sharesAfter: whole,
        cash: fraction > 1e-9 ? round2(fraction * close!) : 0,
        spinShares: 0,
      });
      shares = whole;
    } else if (a.kind === "spinoff") {
      const exact = shares * a.ratio;
      const whole = Math.floor(exact + 1e-9);
      const fraction = exact - whole;
      out.push({ date: a.exDate, event: "ex", kind: a.kind, description, sharesBefore: shares, sharesAfter: shares, cash: 0, spinShares: 0 });
      out.push({
        date: a.payDate,
        event: "pay",
        kind: a.kind,
        description: `${whole} ${a.spinTicker} shares received`,
        sharesBefore: shares,
        sharesAfter: shares,
        cash: fraction > 1e-9 ? round2(fraction * a.spinPrice) : 0,
        spinShares: whole,
        spinTicker: a.spinTicker,
      });
    } else {
      out.push({ date: a.exDate, event: "ex", kind: a.kind, description, sharesBefore: shares, sharesAfter: shares, cash: 0, spinShares: 0 });
      out.push({
        date: a.payDate,
        event: "pay",
        kind: a.kind,
        description: `${shares} × $${a.amount.toFixed(2)} paid`,
        sharesBefore: shares,
        sharesAfter: shares,
        cash: round2(shares * a.amount),
        spinShares: 0,
      });
    }
  }
  // Pay dates can fall after a later ex-date: list by date, ex before pay.
  return out.sort((p, q) => p.date.localeCompare(q.date) || (p.event === q.event ? 0 : p.event === "ex" ? -1 : 1));
}

const round2 = (x: number) => Math.round(x * 100) / 100;
