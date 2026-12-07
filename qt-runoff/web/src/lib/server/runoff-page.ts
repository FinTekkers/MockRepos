/**
 * The page's server load: the holdings (two RPCs, holdings.ts), loaded once
 * per as-of date and cached, the monthly maturities over the horizon, and
 * the assumptions file (read on every load). The page projects the runoff
 * itself, with the same pure functions, so the caps can be edited in the
 * browser; the load also sends the projection at the file's caps, for
 * readers without JavaScript and for the tests. routes/+page.server.ts
 * only wires this up.
 */
import {
  capsFor,
  monthlyMaturities,
  monthsFrom,
  projectRunoff,
  startingHoldings,
  type MaturityMonth,
  type RunoffRow,
  type Split,
} from "../runoff/runoff";
import { readAssumptions, runoffAsOf, type Assumptions } from "./data";
import { PORTFOLIO_NAME, loadHoldings } from "./holdings";

/** The horizon: 24 calendar months from the as-of month. The recording
 * holds the terms of the securities maturing in it, so a longer horizon
 * needs a new `npm run record`. */
export const HORIZON_MONTHS = 24;

interface Loaded {
  positions: number;
  start: Split;
  maturities: MaturityMonth[];
}

export type RunoffPageData =
  | {
      ok: true;
      asOf: string;
      portfolio: string;
      positions: number;
      start: Split;
      maturities: MaturityMonth[];
      assumptions: Assumptions;
      rows: RunoffRow[];
    }
  | { ok: false; error: string };

const cache = new Map<string, Promise<Loaded>>();

export function resetHoldings() {
  cache.clear();
}

async function loadFor(asOf: string): Promise<Loaded> {
  const months = monthsFrom(asOf, HORIZON_MONTHS);
  const { positions, holdings } = await loadHoldings(asOf, months);
  // The page needs no security ids.
  const plain = holdings.map(({ securityId: _id, ...h }) => h);
  return { positions, start: startingHoldings(plain, asOf), maturities: monthlyMaturities(plain, asOf, months) };
}

const errorText = (e: unknown) => (e as { details?: string })?.details || (e as Error)?.message || String(e);

export async function loadRunoffPage(): Promise<RunoffPageData> {
  const asOf = runoffAsOf();
  let assumptions: Assumptions;
  try {
    assumptions = readAssumptions();
  } catch (e) {
    return { ok: false, error: `data/assumptions.json: ${errorText(e)}` };
  }
  let loaded: Loaded;
  try {
    if (!cache.has(asOf)) cache.set(asOf, loadFor(asOf));
    loaded = await cache.get(asOf)!;
  } catch (e) {
    cache.delete(asOf);
    return { ok: false, error: `The holdings for ${asOf} could not be loaded: ${errorText(e)}` };
  }
  const months = loaded.maturities.map((m) => m.month);
  const caps = capsFor(months, assumptions.treasuryCap.perMonth, assumptions.treasuryCap.overrides);
  return {
    ok: true,
    asOf,
    portfolio: PORTFOLIO_NAME,
    positions: loaded.positions,
    start: loaded.start,
    maturities: loaded.maturities,
    assumptions,
    rows: projectRunoff(loaded.start, loaded.maturities, caps, assumptions.reinvestment.billsShare),
  };
}
