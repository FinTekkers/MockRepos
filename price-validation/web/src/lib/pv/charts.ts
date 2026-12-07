/**
 * The per-series chart as a plain Plotly spec (tested without a browser).
 * Colours are the ft-theme tokens as literals, since a Plotly layout cannot
 * read CSS variables. The price is one blue line; bid and ask, where stored,
 * are thin grey lines. Flagged points are markers whose colour AND symbol
 * give the severity; missing days and source outages are shaded bands. Every
 * flag is also a row in the exception table, so colour is never the only cue.
 */
import { SEVERITY_ORDER } from "./checks";
import type { Exception, Series, Severity } from "./types";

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
export const PRICE_COLOR = "#2a78d6";
const QUOTE_COLOR = "#9aa3ae";

export const SEVERITY_STYLE: Record<Severity, { color: string; symbol: string }> = {
  critical: { color: "#b42318", symbol: "x" },
  high: { color: "#e34948", symbol: "diamond" },
  medium: { color: "#c27803", symbol: "triangle-up" },
  low: { color: "#6b7280", symbol: "circle-open" },
};

const CONFIG = { responsive: true, displayModeBar: false, scrollZoom: false };

/** Where a flag sits on the chart: its own value, else that day's price. */
export function flagPoints(s: Series, exceptions: Exception[]): { severity: Severity; date: string; y: number; text: string }[] {
  const price = new Map(s.observations.filter((o) => o.price !== null).map((o) => [o.date, o.price!]));
  return exceptions
    .filter((e) => e.seriesId === s.id && e.rule !== "missing")
    .flatMap((e) => {
      const y = e.value ?? price.get(e.date);
      return y === undefined ? [] : [{ severity: e.severity, date: e.date, y, text: `${e.rule}: ${e.message}` }];
    });
}

/** Shaded day ranges: this series' missing runs and its source's outages. */
export function bands(s: Series, exceptions: Exception[]): { from: string; to: string; severity: Severity }[] {
  return exceptions
    .filter((e) => (e.rule === "missing" && e.seriesId === s.id) || (e.rule === "sourceOutage" && e.seriesId === s.source))
    .map((e) => ({ from: e.from ?? e.date, to: e.date, severity: e.severity }));
}

const shift = (date: string, hours: number) => new Date(Date.parse(`${date}T00:00:00Z`) + hours * 3_600_000).toISOString();

export function seriesSpec(s: Series, exceptions: Exception[]): PlotSpec {
  const priced = s.observations.filter((o) => o.price !== null);
  const quoted = s.observations.filter((o) => o.bid !== null && o.ask !== null);
  const data: Record<string, unknown>[] = [
    {
      type: "scatter",
      mode: "lines",
      name: "Price",
      x: priced.map((o) => o.date),
      y: priced.map((o) => o.price),
      line: { color: PRICE_COLOR, width: 2 },
      hovertemplate: "%{x}<br>price %{y}<extra></extra>",
    },
  ];
  if (quoted.length) {
    for (const k of ["bid", "ask"] as const) {
      data.push({
        type: "scatter",
        mode: "lines+markers",
        name: k === "bid" ? "Bid" : "Ask",
        x: quoted.map((o) => o.date),
        y: quoted.map((o) => o[k]),
        line: { color: QUOTE_COLOR, width: 1, dash: k === "bid" ? "dot" : "dash" },
        marker: { size: 4, color: QUOTE_COLOR },
        hovertemplate: `%{x}<br>${k} %{y}<extra></extra>`,
      });
    }
  }
  const points = flagPoints(s, exceptions);
  for (const sev of SEVERITY_ORDER) {
    const mine = points.filter((p) => p.severity === sev);
    if (!mine.length) continue;
    data.push({
      type: "scatter",
      mode: "markers",
      name: sev,
      x: mine.map((p) => p.date),
      y: mine.map((p) => p.y),
      text: mine.map((p) => p.text),
      marker: { ...SEVERITY_STYLE[sev], size: 11, line: { width: 2, color: SEVERITY_STYLE[sev].color } },
      hovertemplate: "%{x}<br>%{text}<extra></extra>",
    });
  }
  const axis = (title: string) => ({
    title: { text: title, font: { size: 12, color: MUTED } },
    gridcolor: GRID,
    linecolor: LINE,
    zerolinecolor: LINE,
    tickfont: { family: MONO, size: 11, color: MUTED },
  });
  const layout: Record<string, unknown> = {
    margin: { l: 72, r: 16, t: 16, b: 40 },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#ffffff",
    font: { family: MONO, size: 12, color: MUTED },
    hoverlabel: { font: { family: MONO, size: 12, color: INK } },
    xaxis: { ...axis(""), type: "date" },
    yaxis: axis("Price"),
    legend: { orientation: "h", x: 0, y: 1.14, font: { size: 12, color: INK } },
    shapes: bands(s, exceptions).map((b) => ({
      type: "rect",
      xref: "x",
      yref: "paper",
      x0: shift(b.from, -12),
      x1: shift(b.to, 12),
      y0: 0,
      y1: 1,
      line: { width: 0 },
      fillcolor: SEVERITY_STYLE[b.severity].color,
      opacity: 0.14,
    })),
  };
  return { data, layout, config: CONFIG };
}
