/**
 * Plotly specs for the page's two charts, as plain data (tested without a
 * browser). Colours are the ft-theme tokens as literals, since a Plotly
 * layout cannot read CSS variables. The heatmap is diverging: blue for −1,
 * a neutral grey at 0 and red for +1, fixed to [−1, 1] so a colour always
 * means the same correlation. Every cell also prints its value, so colour
 * is never the only cue.
 */
import type { Matrix, Rolling } from "./correlation";

export interface PlotSpec {
  data: Record<string, unknown>[];
  layout: Record<string, unknown>;
  config: Record<string, unknown>;
}

const INK = "#0d1b2a";
const MUTED = "#4a5565";
const LINE = "#dde1e7";
const GRID = "#eef0f3";
const MONO = '"IBM Plex Mono", monospace';
export const LINE_COLOR = "#2a78d6";

/** Diverging scale over [−1, 1]: blue, neutral grey, red. */
export const DIVERGING: [number, string][] = [
  [0, "#184f95"],
  [0.25, "#6da7ec"],
  [0.5, "#f0efec"],
  [0.75, "#ee8a89"],
  [1, "#a8201f"],
];

const CONFIG = { responsive: true, displayModeBar: false, scrollZoom: false };

const axis = (extra: Record<string, unknown> = {}) => ({
  gridcolor: GRID,
  linecolor: LINE,
  zerolinecolor: LINE,
  tickfont: { family: MONO, size: 12, color: INK },
  ...extra,
});

/** A cell's label: two decimals, or "—" for no value. */
export const cellText = (r: number) => (Number.isFinite(r) ? r.toFixed(2) : "—");

/** White text on the dark ends of the scale, ink elsewhere. */
export const cellInk = (r: number) => (Number.isFinite(r) && Math.abs(r) >= 0.7 ? "#ffffff" : INK);

export function heatmapSpec(m: Matrix): PlotSpec {
  // Plotly draws row 0 at the bottom; reverse so the first ticker is on top.
  const rows = [...m.tickers].reverse();
  const z = rows.map((t) => m.matrix[m.tickers.indexOf(t)].map((r) => (Number.isFinite(r) ? r : null)));
  const annotations = rows.flatMap((rowT) =>
    m.tickers.map((colT, j) => {
      const r = m.matrix[m.tickers.indexOf(rowT)][j];
      return {
        x: colT,
        y: rowT,
        text: cellText(r),
        showarrow: false,
        font: { family: MONO, size: 13, color: cellInk(r) },
      };
    })
  );
  return {
    data: [
      {
        type: "heatmap",
        x: m.tickers,
        y: rows,
        z,
        zmin: -1,
        zmax: 1,
        colorscale: DIVERGING,
        xgap: 2,
        ygap: 2,
        colorbar: { thickness: 12, tickfont: { family: MONO, size: 11, color: MUTED }, tickvals: [-1, -0.5, 0, 0.5, 1] },
        hovertemplate: "%{y} / %{x}: %{z:.3f}<extra></extra>",
      },
    ],
    layout: {
      margin: { l: 72, r: 16, t: 8, b: 40 },
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: MONO, size: 12, color: MUTED },
      hoverlabel: { font: { family: MONO, size: 12, color: INK } },
      xaxis: axis({ side: "bottom", showgrid: false }),
      yaxis: axis({ showgrid: false }),
      annotations,
    },
    config: CONFIG,
  };
}

/** Rolling correlation as one line, with the window's full-period value
 * (when given) as a dashed reference. */
export function rollingSpec(r: Rolling, label: string, reference?: number): PlotSpec {
  const shapes =
    reference !== undefined && Number.isFinite(reference)
      ? [
          {
            type: "line",
            xref: "paper",
            yref: "y",
            x0: 0,
            x1: 1,
            y0: reference,
            y1: reference,
            line: { color: MUTED, width: 2, dash: "dash" },
          },
        ]
      : [];
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        x: r.dates,
        y: r.values,
        name: label,
        line: { color: LINE_COLOR, width: 2 },
        hovertemplate: `%{x}<br>${r.window}-day r %{y:.3f}<extra></extra>`,
      },
    ],
    layout: {
      margin: { l: 56, r: 16, t: 8, b: 40 },
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: MONO, size: 12, color: MUTED },
      hoverlabel: { font: { family: MONO, size: 12, color: INK } },
      hovermode: "x unified",
      showlegend: false,
      xaxis: axis({ tickfont: { family: MONO, size: 11, color: MUTED } }),
      yaxis: axis({ range: [-1, 1], tickvals: [-1, -0.5, 0, 0.5, 1], tickfont: { family: MONO, size: 11, color: MUTED } }),
      shapes,
    },
    config: CONFIG,
  };
}
