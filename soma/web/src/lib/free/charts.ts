// US-337: Plotly figures for the free pages' time-series charts, built as
// plain objects so they can be tested without a DOM or Plotly. Each builder
// returns the traces, layout and config PlotlyChart.svelte hands to
// Plotly.react, plus the series its y-axes are fitted to: a level line
// (shares outstanding, month-end AUM) is fitted to the visible dates with
// padding, never from 0; stacked bars and areas always include 0.
// MockRepos: trimmed to the shared helpers plus somaHistorySpec and
// somaMixSpec, the two charts /free/soma draws; the code is otherwise
// unchanged.
import {
  SOMA_MIX_AVG_COLOR,
  SOMA_MIX_BUCKETS,
  SOMA_MIX_COLORS,
  SOMA_MIX_YEARS_RANGE,
  SOMA_STACKS,
  SOMA_STACK_COLORS,
  SOMA_STACK_LABELS,
  mixTooltip,
  weekTooltip,
  type SomaHistoryPoint,
  type SomaMixPoint,
} from "./soma";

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

/** Plotly range-selector buttons: back from the latest date shown. */
export const RANGE_BUTTONS = [
  { count: 1, step: "year", stepmode: "backward", label: "1Y" },
  { count: 5, step: "year", stepmode: "backward", label: "5Y" },
  { step: "all", label: "All" },
];

// The free pages' tokens (src/lib/styles/ft-theme.css), as literals: a
// Plotly layout can't read CSS variables.
const INK = "#0d1b2a";
const MUTED = "#4a5565";
const LINE = "#dde1e7";
const GRID = "#eef0f3";
const MONO = '"IBM Plex Mono", monospace';

const DAY_FORMAT = "%b %-d, %Y";

const CONFIG = { responsive: true, displayModeBar: false, scrollZoom: false };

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

function axis(title: string, extra: Record<string, unknown> = {}) {
  return {
    title: { text: title, standoff: 8 },
    gridcolor: GRID,
    linecolor: LINE,
    zerolinecolor: LINE,
    automargin: true,
    ...extra,
  };
}

function layoutFor(
  xTitle: string,
  hoverformat: string,
  yaxes: Record<string, unknown>,
  extra: Record<string, unknown> = {}
): Record<string, any> {
  return {
    height: 320,
    margin: { l: 8, r: 8, t: 44, b: 8 },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#ffffff",
    font: { family: MONO, size: 12, color: MUTED },
    showlegend: false,
    hovermode: "x unified",
    hoverlabel: { font: { family: MONO, size: 12, color: INK } },
    xaxis: axis(xTitle, {
      type: "date",
      autorange: true,
      hoverformat,
      rangeselector: {
        buttons: RANGE_BUTTONS,
        x: 0,
        xanchor: "left",
        y: 1.02,
        yanchor: "bottom",
        bgcolor: "#f0f2f5",
        activecolor: "#ffffff",
        bordercolor: LINE,
        font: { family: MONO, size: 12, color: INK },
      },
    }),
    ...yaxes,
    ...extra,
  };
}

/** A y-axis with a fixed range: refit() moves it, never a drag. */
function yAxis(
  title: string,
  range: [number, number] | null,
  extra: Record<string, unknown> = {}
) {
  return axis(title, {
    fixedrange: true,
    autorange: range === null,
    ...(range ? { range } : {}),
    ...extra,
  });
}

function withRanges(
  fit: FitTarget[]
): Record<FitTarget["axis"], [number, number] | null> {
  const out = { yaxis: null, yaxis2: null } as Record<
    FitTarget["axis"],
    [number, number] | null
  >;
  for (const t of fit) out[t.axis] = fitY(t, ...ALL_DATES);
  return out;
}

/**
 * /free/soma Holdings over time: weekly Treasury par stacked by
 * SOMA_STACKS from 0, in $ trillions. Hover shows each stack and the
 * week's total in $ billions, as weekTooltip() adds them up.
 */
export function somaHistorySpec(points: SomaHistoryPoint[]): PlotSpec {
  const T = 1e12;
  const x = points.map((p) => p.week);
  const tips = points.map(weekTooltip);
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: true,
      rows: points.map((p) => ({ x: p.week, lo: 0, hi: Number(p.total) / T })),
    },
  ];
  const ranges = withRanges(fit);
  const stacks = SOMA_STACKS.map((stack, s) => ({
    type: "scatter",
    mode: "lines",
    name: SOMA_STACK_LABELS[stack],
    stackgroup: "soma",
    x,
    y: points.map((p) => Number(p.par[stack]) / T),
    customdata: tips.map((t) => t.rows[s].value),
    line: { color: SOMA_STACK_COLORS[stack], width: 0.5 },
    fillcolor: SOMA_STACK_COLORS[stack],
    hovertemplate: `${SOMA_STACK_LABELS[stack]}: %{customdata}<extra></extra>`,
  }));
  // The week's total, drawn along the top of the stack with no line: it
  // only adds a row to the hover.
  const total = {
    type: "scatter",
    mode: "lines",
    name: "Total",
    x,
    y: points.map((p) => Number(p.total) / T),
    customdata: tips.map((t) => t.total),
    line: { color: INK, width: 0 },
    hovertemplate: "Total: %{customdata}<extra></extra>",
  };
  return {
    data: [...stacks, total],
    // No axis titles, as before: the caption says what is plotted.
    layout: layoutFor("", DAY_FORMAT, {
      yaxis: yAxis("", ranges.yaxis, {
        tickprefix: "$",
        ticksuffix: "T",
      }),
    }),
    config: CONFIG,
    fit,
  };
}

/**
 * US-365 /free/soma Maturity mix over time: one 100% bar per quarter,
 * stacked by remaining-maturity bucket from short (light) to long (dark),
 * with the par-weighted average maturity as an orange line on a right-hand
 * axis fixed at SOMA_MIX_YEARS_RANGE. Each bar sits at its quarter's
 * week; the section's own 1Y / 5Y / All buttons pick the points, so the
 * chart has no range buttons and no zoom. Hover shows mixTooltip().
 */
export function somaMixSpec(points: SomaMixPoint[]): PlotSpec {
  const x = points.map((p) => p.week);
  const tips = points.map(mixTooltip);
  // Each bar's width in ms: most of the gap to its nearer neighbour, so a
  // partial latest quarter's short gap doesn't thin every bar.
  const QUARTER_MS = 91 * 24 * 60 * 60 * 1000;
  const ms = x.map((d) => Date.parse(d));
  const width = ms.map(
    (t, i) =>
      0.8 *
      Math.min(
        QUARTER_MS,
        i > 0 ? t - ms[i - 1] : QUARTER_MS,
        i < ms.length - 1 ? ms[i + 1] - t : QUARTER_MS
      )
  );
  const bars = SOMA_MIX_BUCKETS.map((label, b) => ({
    type: "bar",
    name: label,
    x,
    width,
    y: points.map((p) => p.shares[b]),
    customdata: tips.map((t) => t.rows[b].value),
    marker: { color: SOMA_MIX_COLORS[b], line: { color: "#ffffff", width: 0 } },
    hovertemplate: `${label}: %{customdata}<extra></extra>`,
  }));
  const avg = {
    type: "scatter",
    mode: points.length > 1 ? "lines" : "lines+markers",
    name: "Average maturity (right axis)",
    x,
    y: points.map((p) => p.avgYears),
    customdata: tips.map((t) => t.rows[SOMA_MIX_BUCKETS.length].value),
    yaxis: "y2",
    line: { color: SOMA_MIX_AVG_COLOR, width: 2.5 },
    marker: { color: SOMA_MIX_AVG_COLOR, size: 6 },
    hovertemplate: "Average maturity: %{customdata}<extra></extra>",
  };
  // The bar's week, drawn nowhere: it only heads the hover.
  const week = {
    type: "scatter",
    mode: "lines",
    name: "Week",
    x,
    y: points.map(() => 100),
    customdata: tips.map((t) => t.title),
    line: { color: INK, width: 0 },
    hovertemplate: "%{customdata}<extra></extra>",
  };
  const layout = layoutFor(
    "",
    "",
    {
      yaxis: yAxis("", [0, 100], { ticksuffix: "%", dtick: 25 }),
      yaxis2: yAxis("", SOMA_MIX_YEARS_RANGE, {
        overlaying: "y",
        side: "right",
        showgrid: false,
        ticksuffix: " yrs",
        dtick: 3,
      }),
    },
    { barmode: "stack", margin: { l: 8, r: 8, t: 8, b: 8 } }
  );
  // Each bar at its week: a date axis thins its labels to the width.
  const xaxis = axis("", {
    type: "date",
    fixedrange: true,
    hoverformat: DAY_FORMAT,
  });
  return {
    data: [week, ...bars, avg],
    layout: { ...layout, xaxis },
    config: CONFIG,
    fit: [],
  };
}
