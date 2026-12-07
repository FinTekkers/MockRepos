/**
 * The page's server load: the holdings (two RPCs, holdings.ts), projected
 * once per as-of date and cached; then the month the viewer picked
 * (`?month=YYYY-MM`) is drilled into. routes/+page.server.ts only wires
 * this up.
 */
import {
  flowsInMonth,
  largestMonths,
  monthlyLadder,
  projectPortfolio,
  totals,
  type CashFlow,
  type Exclusion,
  type LadderRow,
} from "../ladder/cashflows";
import { ladderAsOf } from "./data";
import { PORTFOLIO_NAME, loadHoldings } from "./holdings";

/** Ten years of calendar months, from the as-of month. */
export const LADDER_MONTHS = 120;

interface Projection {
  asOf: string;
  positions: number;
  until: string;
  rows: LadderRow[];
  flows: CashFlow[];
  excluded: Exclusion[];
}

export type LadderPageData =
  | {
      ok: true;
      asOf: string;
      portfolio: string;
      positions: number;
      until: string;
      rows: LadderRow[];
      totals: { coupon: number; principal: number; total: number };
      largest: LadderRow[];
      excluded: Exclusion[];
      month: string;
      monthFlows: CashFlow[];
    }
  | { ok: false; error: string };

const cache = new Map<string, Promise<Projection>>();

export function resetProjections() {
  cache.clear();
}

async function project(asOf: string): Promise<Projection> {
  const { positions, holdings } = await loadHoldings(asOf);
  const { window, flows, excluded } = projectPortfolio(holdings, asOf, LADDER_MONTHS);
  return { asOf, positions, until: window.until, rows: monthlyLadder(flows, window.months), flows, excluded };
}

const errorText = (e: unknown) => (e as { details?: string })?.details || (e as Error)?.message || String(e);

export async function loadLadderPage(month?: string | null): Promise<LadderPageData> {
  const asOf = ladderAsOf();
  let p: Projection;
  try {
    if (!cache.has(asOf)) cache.set(asOf, project(asOf));
    p = await cache.get(asOf)!;
  } catch (e) {
    cache.delete(asOf);
    return { ok: false, error: `The holdings for ${asOf} could not be loaded: ${errorText(e)}` };
  }
  // An unknown or missing month falls back to the first month of the ladder.
  const picked = p.rows.some((r) => r.month === month) ? month! : p.rows[0].month;
  return {
    ok: true,
    asOf,
    portfolio: PORTFOLIO_NAME,
    positions: p.positions,
    until: p.until,
    rows: p.rows,
    totals: totals(p.rows),
    largest: largestMonths(p.rows, 5),
    excluded: p.excluded,
    month: picked,
    monthFlows: flowsInMonth(p.flows, picked),
  };
}
