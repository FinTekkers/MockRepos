/**
 * Plotly specs for the page's two charts, as plain data (tested without a
 * browser). Colours are the ft-theme tokens as literals, since a Plotly
 * layout cannot read CSS variables; the P&L series uses one blue and the
 * VaR thresholds ink (99%) and muted dashes (95%). Exceptions are red
 * markers and are also listed in a table, so colour is never the only cue.
 */
import type { Backtest, RiskRow } from "./risk";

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
export const PNL_COLOR = "#2a78d6";
export const EXCEPTION_COLOR = "#e34948";

const CONFIG = { responsive: true, displayModeBar: false, scrollZoom: false };

function baseLayout(xTitle: string, yTitle: string): Record<string, unknown> {
  const axis = (title: string) => ({
    title: { text: title, font: { size: 12, color: MUTED } },
    gridcolor: GRID,
    linecolor: LINE,
    zerolinecolor: LINE,
    tickfont: { family: MONO, size: 11, color: MUTED },
  });
  return {
    margin: { l: 72, r: 16, t: 16, b: 48 },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#ffffff",
    font: { family: MONO, size: 12, color: MUTED },
    hoverlabel: { font: { family: MONO, size: 12, color: INK } },
    xaxis: axis(xTitle),
    yaxis: axis(yTitle),
    legend: { orientation: "h", x: 0, y: 1.12, font: { size: 12, color: INK } },
    bargap: 0.05,
  };
}

/** Histogram of daily P&L with the historical VaR thresholds as lines. */
export function histogramSpec(pnl: number[], rows: RiskRow[]): PlotSpec {
  const layout = baseLayout("Daily P&L ($)", "Days");
  const style = (c: number) => (c >= 0.99 ? { color: INK, dash: "solid" } : { color: MUTED, dash: "dash" });
  layout.shapes = rows.map((r) => ({
    type: "line",
    xref: "x",
    yref: "paper",
    x0: -r.historical.var,
    x1: -r.historical.var,
    y0: 0,
    y1: 1,
    line: { width: 2, ...style(r.confidence) },
  }));
  layout.annotations = rows.map((r, i) => ({
    x: -r.historical.var,
    y: 0.95 - i * 0.12,
    xref: "x",
    yref: "paper",
    xanchor: "right",
    showarrow: false,
    text: `${Math.round(r.confidence * 100)}% VaR`,
    font: { family: MONO, size: 11, color: INK },
    bgcolor: "rgba(255,255,255,0.85)",
  }));
  return {
    data: [
      {
        type: "histogram",
        x: pnl,
        nbinsx: 60,
        name: "Daily P&L",
        marker: { color: PNL_COLOR, line: { color: "#ffffff", width: 1 } },
        hovertemplate: "P&L %{x}<br>%{y} days<extra></extra>",
      },
    ],
    layout,
    config: CONFIG,
  };
}

/** Daily P&L against the rolling −VaR lines, exceptions marked. */
export function backtestSpec(tests: Backtest[]): PlotSpec {
  const layout = baseLayout("", "P&L ($)");
  const path = tests[0]?.path ?? [];
  const data: Record<string, unknown>[] = [
    {
      type: "bar",
      x: path.map((d) => d.date),
      y: path.map((d) => d.pnl),
      name: "Daily P&L",
      marker: { color: PNL_COLOR },
      hovertemplate: "%{x}<br>P&L %{y:,.0f}<extra></extra>",
    },
  ];
  for (const bt of tests) {
    const top = bt.confidence >= 0.99;
    data.push({
      type: "scatter",
      mode: "lines",
      line: { shape: "hv", width: 2, color: top ? INK : MUTED, dash: top ? "solid" : "dash" },
      x: bt.path.map((d) => d.date),
      y: bt.path.map((d) => -d.var),
      name: `−${Math.round(bt.confidence * 100)}% VaR`,
      hovertemplate: `%{x}<br>−VaR %{y:,.0f}<extra></extra>`,
    });
  }
  const top = tests[tests.length - 1];
  if (top) {
    data.push({
      type: "scatter",
      mode: "markers",
      x: top.exceptions.map((d) => d.date),
      y: top.exceptions.map((d) => d.pnl),
      name: `${Math.round(top.confidence * 100)}% exceptions`,
      marker: { color: EXCEPTION_COLOR, size: 9, line: { color: "#ffffff", width: 2 } },
      hovertemplate: "%{x}<br>exception %{y:,.0f}<extra></extra>",
    });
  }
  return { data, layout, config: CONFIG };
}
