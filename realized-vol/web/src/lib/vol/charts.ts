/**
 * Plotly specs for the page's two charts, as plain data (tested without a
 * browser). Colours are fixed literals since a Plotly layout cannot read
 * CSS variables: the three rolling windows use three blues from light to
 * dark (short to long) plus distinct dashes, and EWMA is a solid ink line,
 * so colour is never the only cue. The cone draws min/max and quartile
 * bands with the median and the latest value as labelled lines.
 */
import type { ConeRow, DatedValue } from "./vol";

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
export const WINDOW_COLORS = ["#86b6ef", "#2a78d6", "#14407a"];
const WINDOW_DASHES = ["solid", "dot", "dash"];
export const LATEST_COLOR = "#e34948";

const CONFIG = { responsive: true, displayModeBar: false, scrollZoom: false };

function baseLayout(xTitle: string, yTitle: string, xType?: string): Record<string, unknown> {
  const axis = (title: string) => ({
    title: { text: title, font: { size: 12, color: MUTED } },
    gridcolor: GRID,
    linecolor: LINE,
    zerolinecolor: LINE,
    tickfont: { family: MONO, size: 11, color: MUTED },
  });
  return {
    margin: { l: 64, r: 16, t: 16, b: 48 },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#ffffff",
    font: { family: MONO, size: 12, color: MUTED },
    hoverlabel: { font: { family: MONO, size: 12, color: INK } },
    xaxis: { ...axis(xTitle), ...(xType ? { type: xType } : {}) },
    yaxis: { ...axis(yTitle), tickformat: ".0%", rangemode: "tozero" },
    legend: { orientation: "h", x: 0, y: 1.12, font: { size: 12, color: INK } },
    hovermode: "x unified",
  };
}

/** Rolling vol per window, with the EWMA overlay. */
export function rollingSpec(rolling: { window: number; series: DatedValue[] }[], ewma: DatedValue[], lambda: number): PlotSpec {
  const data: Record<string, unknown>[] = rolling.map((r, i) => ({
    type: "scatter",
    mode: "lines",
    x: r.series.map((d) => d.date),
    y: r.series.map((d) => d.value),
    name: `${r.window}-day`,
    line: { color: WINDOW_COLORS[i % 3], width: 1.75, dash: WINDOW_DASHES[i % 3] },
    hovertemplate: `${r.window}-day %{y:.1%}<extra></extra>`,
  }));
  data.push({
    type: "scatter",
    mode: "lines",
    x: ewma.map((d) => d.date),
    y: ewma.map((d) => d.value),
    name: `EWMA λ ${lambda}`,
    line: { color: INK, width: 1.5 },
    hovertemplate: `EWMA %{y:.1%}<extra></extra>`,
  });
  return { data, layout: baseLayout("", "Annualised volatility"), config: CONFIG };
}

/** The cone: min–max and quartile bands by window, median and latest. */
export function coneSpec(cone: ConeRow[]): PlotSpec {
  const x = cone.map((c) => String(c.window));
  const line = (key: keyof ConeRow, name: string, style: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    type: "scatter",
    mode: "lines+markers",
    x,
    y: cone.map((c) => c[key]),
    name,
    line: { width: 1.5, ...style },
    marker: { size: 6, color: style.color },
    hovertemplate: `${name} %{y:.1%}<extra></extra>`,
    ...extra,
  });
  const data = [
    line("min", "Min", { color: "#86b6ef", dash: "dot" }),
    line("max", "Max", { color: "#86b6ef", dash: "dot" }, { fill: "tonexty", fillcolor: "rgba(134,182,239,0.18)" }),
    line("q25", "25th pct", { color: "#2a78d6" }),
    line("q75", "75th pct", { color: "#2a78d6" }, { fill: "tonexty", fillcolor: "rgba(42,120,214,0.22)" }),
    line("median", "Median", { color: "#14407a", dash: "dash" }),
    line("latest", "Latest", { color: LATEST_COLOR, width: 2.5 }),
  ];
  const layout = baseLayout("Window (days of returns)", "Annualised volatility", "category");
  // Filled traces otherwise reverse the legend order.
  layout.legend = { ...(layout.legend as object), traceorder: "normal" };
  return { data, layout, config: CONFIG };
}
