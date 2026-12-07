/**
 * The payoff chart's Plotly spec, as plain data (tested without a browser).
 * Colours are the ft-theme tokens as literals, since a Plotly layout cannot
 * read CSS variables. The expiry P&L is a solid blue line, today's model
 * P&L a dashed ink line, strikes and the current spot are labelled vertical
 * guides, so colour is never the only cue.
 */
import type { Inputs } from "./bs";
import { pnlAtExpiry, pnlToday, spotGrid, type Leg } from "./strategy";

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
export const EXPIRY_COLOR = "#2a78d6";

const CONFIG = { responsive: true, displayModeBar: false, scrollZoom: false };

/** Expiry and today P&L per share over spot ±`range` (fraction) around the
 * current spot. */
export function payoffSpec(legs: Leg[], market: Inputs, range = 0.3, points = 121): PlotSpec {
  const strikes = legs.map((l) => l.strike);
  const lo = Math.max(0.01, Math.min(market.spot * (1 - range), ...strikes.map((k) => k * 0.9)));
  const hi = Math.max(market.spot * (1 + range), ...strikes.map((k) => k * 1.1));
  const x = spotGrid(lo, hi, points, strikes);
  const axis = (title: string) => ({
    title: { text: title, font: { size: 12, color: MUTED } },
    gridcolor: GRID,
    linecolor: LINE,
    zerolinecolor: MUTED,
    tickfont: { family: MONO, size: 11, color: MUTED },
  });
  const guide = (at: number, dash: string) => ({
    type: "line",
    xref: "x",
    yref: "paper",
    x0: at,
    x1: at,
    y0: 0,
    y1: 1,
    line: { width: 1, color: MUTED, dash },
  });
  const label = (at: number, text: string, y: number) => ({
    x: at,
    y,
    xref: "x",
    yref: "paper",
    showarrow: false,
    text,
    font: { family: MONO, size: 11, color: INK },
    bgcolor: "rgba(255,255,255,0.85)",
  });
  const uniqueStrikes = [...new Set(strikes)];
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        x,
        y: x.map((s) => pnlAtExpiry(legs, s)),
        name: "P&L at expiry",
        line: { color: EXPIRY_COLOR, width: 2.5 },
        hovertemplate: "spot %{x:.2f}<br>expiry P&L %{y:.2f}<extra></extra>",
      },
      {
        type: "scatter",
        mode: "lines",
        x,
        y: x.map((s) => pnlToday(legs, s, market)),
        name: "P&L today (model)",
        line: { color: INK, width: 1.5, dash: "dash" },
        hovertemplate: "spot %{x:.2f}<br>today P&L %{y:.2f}<extra></extra>",
      },
    ],
    layout: {
      margin: { l: 64, r: 16, t: 16, b: 48 },
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: MONO, size: 12, color: MUTED },
      hoverlabel: { font: { family: MONO, size: 12, color: INK } },
      xaxis: axis("Underlying price at expiry"),
      yaxis: axis("P&L per share"),
      legend: { orientation: "h", x: 0, y: 1.12, font: { size: 12, color: INK } },
      shapes: [guide(market.spot, "dot"), ...uniqueStrikes.map((k) => guide(k, "dash"))],
      annotations: [
        label(market.spot, "spot", 0.04),
        ...uniqueStrikes.map((k, j) => label(k, `K ${k}`, 0.96 - j * 0.08)),
      ],
    },
    config: CONFIG,
  };
}
