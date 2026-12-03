// US-337: Plotly figures for the free pages' time-series charts, built as
// plain objects so they can be tested without a DOM or Plotly. Each builder
// returns the traces, layout and config PlotlyChart.svelte hands to
// Plotly.react, plus the series its y-axes are fitted to.
// MockRepos: trimmed to the shared helpers plus sigmaSpec and chopSpec, the
// two charts /free/sigma-moves draws; the code is otherwise unchanged.
import { dateLabel } from "./etf";
import { sigmaLabel, type SigmaPoint } from "./sigma";
import {
  CHOP_STREAK,
  CHOP_THRESHOLD_LABEL,
  CHOP_WINDOW,
  CHOP_Y_MAX,
  bearBands,
  moveLabel,
  type ChopWeek,
} from "./chop";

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

export const SIGMA_COLOR = "#2f5bb7";
const SIGMA_BAND_FILL = "rgba(47, 91, 183, 0.12)";
export const CHOP_BAR_COLOR = "#2f5bb7";
export const CHOP_STREAK_COLOR = "#e8a33d";
export const BEAR_FILL = "rgba(74, 85, 101, 0.14)";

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
 * US-341 /free/sigma-moves: each day's σ move as a line over a shaded
 * ±`band` "normal range", with the latest value and each listed outlier
 * annotated (date and σ). The page's own 1Y / 5Y / All buttons pick the
 * points, so the chart has no range buttons of its own.
 */
export function sigmaSpec(
  points: SigmaPoint[],
  marks: { latest: SigmaPoint; outliers: SigmaPoint[] },
  band: number
): PlotSpec {
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: points.map((p) => ({
        x: p.date,
        lo: Math.min(p.sigma, -band),
        hi: Math.max(p.sigma, band),
      })),
    },
  ];
  const ranges = withRanges(fit);
  const first = points.length ? points[0].date : "";
  const last = points.length ? points[points.length - 1].date : "";
  const span = Date.parse(last) - Date.parse(first) || 1;
  const font = { family: MONO, size: 11, color: INK };
  // Beside its point, towards the middle of the chart so it never widens
  // the x range, and hanging inward from the point's height so it stays
  // clear of the latest's label in the top margin.
  const outlier = (p: SigmaPoint) => {
    const right = (Date.parse(p.date) - Date.parse(first)) / span > 0.5;
    return {
      x: p.date,
      y: p.sigma,
      text: `${dateLabel(p.date)} · ${sigmaLabel(p.sigma)}`,
      showarrow: true,
      arrowhead: 0,
      arrowcolor: MUTED,
      ax: right ? -16 : 16,
      ay: 0,
      xanchor: right ? "right" : "left",
      yanchor: p.sigma < 0 ? "bottom" : "top",
      font,
      bgcolor: "rgba(255, 255, 255, 0.85)",
    };
  };
  const latest = {
    x: marks.latest.date,
    y: marks.latest.sigma,
    text: `Latest ${sigmaLabel(marks.latest.sigma)}, ${dateLabel(
      marks.latest.date
    )}`,
    showarrow: true,
    arrowhead: 0,
    arrowcolor: MUTED,
    ax: 0,
    ayref: "y",
    ay: ranges.yaxis ? ranges.yaxis[1] : band,
    xanchor: "right",
    yanchor: "bottom",
    font,
  };
  // The latest's own label already gives its date and σ.
  const listed = marks.outliers.filter((p) => p.date !== marks.latest.date);
  const layout = layoutFor(
    "",
    DAY_FORMAT,
    {
      yaxis: yAxis("", ranges.yaxis, {
        ticksuffix: "σ",
        zerolinecolor: MUTED,
      }),
    },
    {
      margin: { l: 8, r: 8, t: 28, b: 8 },
      shapes: [
        {
          type: "rect",
          xref: "paper",
          x0: 0,
          x1: 1,
          yref: "y",
          y0: -band,
          y1: band,
          fillcolor: SIGMA_BAND_FILL,
          line: { width: 0 },
          layer: "below",
        },
      ],
      annotations: [...listed.map(outlier), latest],
    }
  );
  const xaxis = { ...layout.xaxis };
  delete xaxis.rangeselector;
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        name: "σ move",
        x: points.map((p) => p.date),
        y: points.map((p) => p.sigma),
        line: { color: SIGMA_COLOR, width: 1 },
        hovertemplate: "σ move: %{y:.2f}σ<extra></extra>",
      },
    ],
    layout: { ...layout, xaxis },
    config: CONFIG,
    fit,
  };
}

/** `iso` moved by `days` (fractions too), as a Plotly date-axis value. */
function shiftDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
}

/**
 * US-367 /free/sigma-moves's chop panel: one bar per week, its count of big
 * weeks among the trailing CHOP_WINDOW, with the current streak's bars in
 * CHOP_STREAK_COLOR and each bear-market run shaded behind the bars. The
 * shading is built from `weeks` only, so it never reaches past the range
 * shown; its edges sit half a week either side, between bars. The y-axis
 * is 0 to CHOP_Y_MAX, and grows only for a week above it.
 */
export function chopSpec(weeks: ChopWeek[]): PlotSpec {
  const yMax = weeks.reduce((m, [, count]) => Math.max(m, count), CHOP_Y_MAX);
  const layout = layoutFor(
    "",
    DAY_FORMAT,
    {
      yaxis: yAxis("", [0, yMax], {
        tickformat: "d",
        dtick: 2,
        zerolinecolor: MUTED,
      }),
    },
    {
      margin: { l: 8, r: 8, t: 16, b: 8 },
      hovermode: "closest",
      bargap: 0.15,
      shapes: bearBands(weeks).map(([first, last]) => ({
        type: "rect",
        xref: "x",
        x0: shiftDays(first, -3.5),
        x1: shiftDays(last, 3.5),
        yref: "paper",
        y0: 0,
        y1: 1,
        fillcolor: BEAR_FILL,
        line: { width: 0 },
        layer: "below",
      })),
    }
  );
  const xaxis = { ...layout.xaxis };
  delete xaxis.rangeselector;
  return {
    data: [
      {
        type: "bar",
        name: "Big weeks",
        x: weeks.map(([d]) => d),
        y: weeks.map(([, count]) => count),
        customdata: weeks.map(([, , , ret]) => [moveLabel(ret)]),
        marker: {
          color: weeks.map(([, , flag]) =>
            flag & CHOP_STREAK ? CHOP_STREAK_COLOR : CHOP_BAR_COLOR
          ),
        },
        hovertemplate: `Week ending %{x|${DAY_FORMAT}}<br>Return: %{customdata[0]}<br>%{y} of ${CHOP_WINDOW} weeks moved ${CHOP_THRESHOLD_LABEL}+<extra></extra>`,
      },
    ],
    layout: { ...layout, xaxis },
    config: CONFIG,
    fit: [],
  };
}
