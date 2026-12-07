/**
 * The frontier chart's Plotly spec, as plain data (tested without a
 * browser). Colours are the ft-theme tokens as literals, since a Plotly
 * layout cannot read CSS variables. x is annualised volatility and y the
 * annualised mean return, both in percent. Markers differ in shape as well
 * as colour, and every asset is labelled, so colour is never the only cue.
 */
import type { Portfolio } from "./optimizer";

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
export const FRONTIER_COLOR = "#2a78d6";
export const ASSET_COLOR = "#4a5565";
export const MINVAR_COLOR = "#1a7f5a";
export const SHARPE_COLOR = "#c2410c";

const CONFIG = { responsive: true, displayModeBar: false, scrollZoom: false };
const pct = (x: number) => x * 100;

const axis = (title: string, extra: Record<string, unknown> = {}) => ({
  title: { text: title, font: { family: MONO, size: 12, color: MUTED } },
  gridcolor: GRID,
  linecolor: LINE,
  zerolinecolor: LINE,
  ticksuffix: "%",
  tickfont: { family: MONO, size: 11, color: MUTED },
  ...extra,
});

export interface FrontierChartInput {
  frontier: Portfolio[];
  assets: { ticker: string; ret: number; vol: number }[];
  minVar: Portfolio;
  maxSharpe: Portfolio | null;
  selected?: Portfolio | null;
  rf: number;
}

const point = (name: string, p: Portfolio, color: string, symbol: string, size: number) => ({
  type: "scatter",
  mode: "markers",
  name,
  x: [pct(p.vol)],
  y: [pct(p.ret)],
  marker: { color, symbol, size, line: { color: "#ffffff", width: 1 } },
  hovertemplate: `${name}<br>vol %{x:.2f}%<br>return %{y:.2f}%<extra></extra>`,
});

export function frontierSpec(input: FrontierChartInput): PlotSpec {
  const { frontier, assets, minVar, maxSharpe, selected, rf } = input;
  const data: Record<string, unknown>[] = [
    {
      type: "scatter",
      mode: "lines",
      name: "Efficient frontier",
      x: frontier.map((p) => pct(p.vol)),
      y: frontier.map((p) => pct(p.ret)),
      line: { color: FRONTIER_COLOR, width: 2.5 },
      hovertemplate: "frontier<br>vol %{x:.2f}%<br>return %{y:.2f}%<extra></extra>",
    },
    {
      type: "scatter",
      mode: "markers+text",
      name: "Assets",
      x: assets.map((a) => pct(a.vol)),
      y: assets.map((a) => pct(a.ret)),
      text: assets.map((a) => a.ticker),
      textposition: "top center",
      textfont: { family: MONO, size: 12, color: INK },
      marker: { color: ASSET_COLOR, size: 8, symbol: "circle" },
      hovertemplate: "%{text}<br>vol %{x:.2f}%<br>return %{y:.2f}%<extra></extra>",
    },
  ];
  if (maxSharpe) {
    // The capital market line: from the risk-free rate through the tangency
    // portfolio, drawn out to the widest point on the chart.
    const xMax = Math.max(...assets.map((a) => a.vol), ...frontier.map((p) => p.vol)) * 1.05;
    data.push({
      type: "scatter",
      mode: "lines",
      name: "Capital market line",
      x: [0, pct(xMax)],
      y: [pct(rf), pct(rf + maxSharpe.sharpe * xMax)],
      line: { color: SHARPE_COLOR, width: 1.5, dash: "dash" },
      hoverinfo: "skip",
    });
  }
  data.push(point("Min variance", minVar, MINVAR_COLOR, "diamond", 13));
  if (maxSharpe) data.push(point("Max Sharpe", maxSharpe, SHARPE_COLOR, "star", 16));
  if (selected) {
    data.push({
      ...point("Selected", selected, INK, "circle-open", 20),
      marker: { color: INK, symbol: "circle-open", size: 20, line: { color: INK, width: 2 } },
    });
  }
  const yValues = [...assets.map((a) => a.ret), ...frontier.map((p) => p.ret), rf];
  const pad = (Math.max(...yValues) - Math.min(...yValues)) * 0.1 || 0.01;
  return {
    data,
    layout: {
      margin: { l: 64, r: 16, t: 8, b: 48 },
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: MONO, size: 12, color: MUTED },
      hoverlabel: { font: { family: MONO, size: 12, color: INK } },
      showlegend: true,
      legend: { orientation: "h", y: -0.18, font: { family: MONO, size: 11, color: MUTED } },
      xaxis: axis("Annualised volatility", { rangemode: "tozero" }),
      yaxis: axis("Annualised mean return", { range: [pct(Math.min(...yValues) - pad), pct(Math.max(...yValues) + pad)] }),
    },
    config: CONFIG,
  };
}
