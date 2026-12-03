// US-337: Plotly figures for the free pages' time-series charts, built as
// plain objects so they can be tested without a DOM or Plotly. Each builder
// returns the traces, layout and config PlotlyChart.svelte hands to
// Plotly.react, plus the series its y-axes are fitted to: a level line
// (shares outstanding, month-end AUM) is fitted to the visible dates with
// padding, never from 0; stacked bars and areas always include 0.
// MockRepos: trimmed to what /free/corporate-bond/crwv-2030 uses: the
// PlotSpec type (its two specs are built in corporateBond.ts) and the
// y-refit helpers PlotlyChart.svelte imports. The code is otherwise
// unchanged; the other pages' specs and their imports were removed.
/** One date's extent on a fitted axis. `x` is an ISO date. */
export interface FitRow {
  x: string;
  lo: number;
  hi: number;
}

export interface FitTarget {
  axis: "yaxis" | "yaxis2";
  rows: FitRow[];
  /** Keep 0 in the range: stacked bars and areas. */
  zero: boolean;
}

export interface PlotSpec {
  data: Record<string, unknown>[];
  layout: Record<string, any>;
  config: Record<string, unknown>;
  fit: FitTarget[];
}

/** Share of the visible span added above and below a fitted range. */
export const FIT_PAD = 0.05;

/** The x window that covers every date: an "All" or autorange relayout. */
export const ALL_DATES: [string, string] = ["0000-01-01", "9999-12-31"];

/**
 * The y range showing `t`'s rows dated within [x0, x1] (ISO-like strings,
 * compared as text), padded by `pad` of their span; with `zero`, 0 stays in
 * range and the side at 0 gets no padding. A flat series is padded by 0.5%
 * of its value so the axis never collapses. Null when no row is visible.
 */
export function fitY(
  t: FitTarget,
  x0: string,
  x1: string,
  pad = FIT_PAD
): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const r of t.rows) {
    if (r.x < x0 || r.x > x1) continue;
    min = Math.min(min, r.lo);
    max = Math.max(max, r.hi);
  }
  if (min > max) return null;
  if (t.zero) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  const span = max - min;
  const p = span ? span * pad : Math.abs(max) * 0.005 || 1;
  return [t.zero && min === 0 ? 0 : min - p, t.zero && max === 0 ? 0 : max + p];
}

/** The relayout update fitting each of `spec`'s axes to [x0, x1]. */
export function refit(
  spec: PlotSpec,
  x0: string,
  x1: string
): Record<string, [number, number]> {
  const update: Record<string, [number, number]> = {};
  for (const t of spec.fit) {
    const range = fitY(t, x0, x1);
    if (range) update[`${t.axis}.range`] = range;
  }
  return update;
}

const own = (o: object, k: string) =>
  Object.prototype.hasOwnProperty.call(o, k);

/** A Plotly date-axis value as an ISO-like string. */
function dateText(v: unknown): string {
  return typeof v === "number"
    ? new Date(v).toISOString().slice(0, 19).replace("T", " ")
    : String(v);
}

/**
 * The x window a `plotly_relayout` event moved to, or null when it didn't
 * move x. A range button, drag-zoom or double-click sends xaxis keys; the
 * y-only updates refit() makes send none, so a refit never refits again.
 */
export function relayoutWindow(
  event: Record<string, unknown> | null | undefined
): [string, string] | null {
  if (!event) return null;
  if (own(event, "xaxis.autorange") && event["xaxis.autorange"]) {
    return ALL_DATES;
  }
  const range = own(event, "xaxis.range") ? event["xaxis.range"] : null;
  if (Array.isArray(range) && range.length === 2) {
    return [dateText(range[0]), dateText(range[1])];
  }
  if (own(event, "xaxis.range[0]") && own(event, "xaxis.range[1]")) {
    return [
      dateText(event["xaxis.range[0]"]),
      dateText(event["xaxis.range[1]"]),
    ];
  }
  return null;
}
