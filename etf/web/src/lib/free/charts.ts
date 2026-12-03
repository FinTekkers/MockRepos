// US-337: Plotly figures for the free pages' time-series charts, built as
// plain objects so they can be tested without a DOM or Plotly. Each builder
// returns the traces, layout and config PlotlyChart.svelte hands to
// Plotly.react, plus the series its y-axes are fitted to: a level line
// (shares outstanding, month-end AUM) is fitted to the visible dates with
// padding, never from 0; stacked bars and areas always include 0.
//
// MockRepos: trimmed to the shared helpers plus the ETF page's three
// builders (sharesSpec, flowsSpec, feesSpec); the other pages' builders,
// their imports and colours were removed. The kept code is unchanged.
import {
  compactDollars,
  dateLabel,
  feeRunRate,
  groupDigits,
  type EtfFeeMonth,
  type EtfMonth,
  type EtfPoint,
} from "./etf";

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

export const ETF_SHARES_COLOR = "#2f5bb7";
export const ETF_NET_COLOR = "#2f5bb7";
export const ETF_MARKET_COLOR = "#e8a33d";
export const ETF_AUM_COLOR = INK;
export const ETF_FEE_COLOR = "#5b8def";
export const ETF_RUN_RATE_COLOR = "#e8a33d";

const DAY_FORMAT = "%b %-d, %Y";
const MONTH_FORMAT = "%b %Y";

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

const num = (v: string | null, unit: number) =>
  v === null ? null : Number(v) / unit;

/** /free/etf/[ticker] chart 1: daily shares outstanding, in billions. */
export function sharesSpec(points: EtfPoint[]): PlotSpec {
  const B = 1e9;
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: points.map(([x, v]) => ({
        x,
        lo: Number(v) / B,
        hi: Number(v) / B,
      })),
    },
  ];
  const ranges = withRanges(fit);
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        name: "Shares outstanding, daily",
        x: points.map(([d]) => d),
        y: points.map(([, v]) => Number(v) / B),
        customdata: points.map(([, v]) => groupDigits(v)),
        line: { color: ETF_SHARES_COLOR, width: 2 },
        hovertemplate: "Shares outstanding: %{customdata}<extra></extra>",
      },
    ],
    layout: layoutFor("Date", DAY_FORMAT, {
      yaxis: yAxis("Shares outstanding (billions)", ranges.yaxis, {
        ticksuffix: "B",
      }),
    }),
    config: CONFIG,
    fit,
  };
}

/**
 * /free/etf/[ticker] chart 2: each month's net flows and market move as bars
 * stacked up from 0 (positive) and down from 0 (negative), with month-end
 * AUM as a line on the right axis. Values in $ billions; a null month is a
 * gap, never a zero bar.
 */
export function flowsSpec(months: EtfMonth[]): PlotSpec {
  const B = 1e9;
  const x = months.map((m) => `${m.month}-01`);
  const bars: FitRow[] = [];
  const aum: FitRow[] = [];
  months.forEach((m, i) => {
    const parts = [num(m.netFlows, B), num(m.marketMove, B)].filter(
      (v): v is number => v !== null
    );
    if (parts.length) {
      bars.push({
        x: x[i],
        lo: parts.filter((v) => v < 0).reduce((a, v) => a + v, 0),
        hi: parts.filter((v) => v > 0).reduce((a, v) => a + v, 0),
      });
    }
    const end = num(m.aumEnd, B);
    if (end !== null) aum.push({ x: x[i], lo: end, hi: end });
  });
  const fit: FitTarget[] = [
    { axis: "yaxis", zero: true, rows: bars },
    { axis: "yaxis2", zero: false, rows: aum },
  ];
  const ranges = withRanges(fit);
  const bar = (
    name: string,
    key: "netFlows" | "marketMove",
    color: string
  ) => ({
    type: "bar",
    name,
    x,
    y: months.map((m) => num(m[key], B)),
    customdata: months.map((m) =>
      m[key] === null ? "" : compactDollars(m[key] as string)
    ),
    marker: { color },
    hovertemplate: `${name}: %{customdata}<extra></extra>`,
  });
  return {
    data: [
      bar("Net flows", "netFlows", ETF_NET_COLOR),
      bar("Market move", "marketMove", ETF_MARKET_COLOR),
      {
        type: "scatter",
        mode: "lines",
        name: "Month-end AUM (right axis)",
        x,
        y: months.map((m) => num(m.aumEnd, B)),
        customdata: months.map((m) =>
          m.aumEnd === null ? "" : compactDollars(m.aumEnd)
        ),
        yaxis: "y2",
        connectgaps: false,
        line: { color: ETF_AUM_COLOR, width: 1.5 },
        hovertemplate: "Month-end AUM: %{customdata}<extra></extra>",
      },
    ],
    layout: layoutFor(
      "Month",
      MONTH_FORMAT,
      {
        yaxis: yAxis("Monthly change in AUM", ranges.yaxis, {
          tickprefix: "$",
          ticksuffix: "B",
          zerolinecolor: MUTED,
        }),
        yaxis2: yAxis("Month-end AUM", ranges.yaxis2, {
          overlaying: "y",
          side: "right",
          showgrid: false,
          tickprefix: "$",
          ticksuffix: "B",
        }),
      },
      { barmode: "relative", bargap: 0.3 }
    ),
    config: CONFIG,
    fit,
  };
}

/**
 * /free/etf/[ticker] chart 3: estimated fee revenue per month, in $ millions,
 * with its annualised run rate (US-346) as a line on the right axis.
 */
export function feesSpec(months: EtfFeeMonth[]): PlotSpec {
  const M = 1e6;
  const x = months.map((m) => `${m.month}-01`);
  const rate = months.map((m) => feeRunRate(m.fee, m.days));
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: true,
      rows: months.flatMap((m, i) =>
        m.fee === null
          ? []
          : [{ x: x[i], lo: Number(m.fee) / M, hi: Number(m.fee) / M }]
      ),
    },
    {
      axis: "yaxis2",
      zero: true,
      rows: rate.flatMap((r, i) =>
        r === null ? [] : [{ x: x[i], lo: r / M, hi: r / M }]
      ),
    },
  ];
  const ranges = withRanges(fit);
  return {
    data: [
      {
        type: "bar",
        name: "Estimated gross fee revenue",
        x,
        y: months.map((m) => num(m.fee, M)),
        customdata: months.map((m) =>
          m.fee === null ? "" : compactDollars(m.fee)
        ),
        marker: { color: ETF_FEE_COLOR },
        hovertemplate: "Estimated fee revenue: %{customdata}<extra></extra>",
      },
      {
        type: "scatter",
        mode: "lines+markers",
        name: "Annualised run rate (right axis)",
        x,
        y: rate.map((r) => (r === null ? null : r / M)),
        customdata: rate.map((r) => (r === null ? "" : compactDollars(r))),
        yaxis: "y2",
        connectgaps: false,
        line: { color: ETF_RUN_RATE_COLOR, width: 2 },
        marker: { color: ETF_RUN_RATE_COLOR, size: 5 },
        hovertemplate:
          "Annualised run rate: %{customdata} a year<extra></extra>",
      },
    ],
    layout: layoutFor(
      "Month",
      MONTH_FORMAT,
      {
        yaxis: yAxis("Monthly fee", ranges.yaxis, {
          tickprefix: "$",
          ticksuffix: "M",
        }),
        yaxis2: yAxis("Annualised run rate ($ per year)", ranges.yaxis2, {
          overlaying: "y",
          side: "right",
          showgrid: false,
          tickprefix: "$",
          ticksuffix: "M",
        }),
      },
      { bargap: 0.3 }
    ),
    config: CONFIG,
    fit,
  };
}
