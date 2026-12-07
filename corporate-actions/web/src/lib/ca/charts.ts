/**
 * The page's price chart as a plain Plotly spec (tested without a browser).
 * Colours are the dataviz reference palette's first three categorical
 * slots, validated on a white surface; text stays in ink. Everything is in
 * dollars on one axis: the total-return index is rebased to the first
 * adjusted close, so it starts where the adjusted line starts.
 */
import type { Action, AdjustedBar, IndexPoint } from "./types";
import { describe } from "./actions";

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
export const COLORS = { raw: "#2a78d6", adjusted: "#eb6834", total: "#1baf7a" };

/** The total-return index in dollars, starting at the first adjusted close. */
export function rebased(tr: IndexPoint[], start: number): number[] {
  const base = tr[0]?.value ?? 1;
  return tr.map((p) => (p.value / base) * start);
}

export function priceSpec(bars: AdjustedBar[], tr: IndexPoint[], actions: Action[]): PlotSpec {
  const x = bars.map((b) => b.date);
  const closeOn = new Map(bars.map((b) => [b.date, b.close]));
  const line = (name: string, y: number[], color: string, dash = "solid") => ({
    type: "scatter",
    mode: "lines",
    name,
    x,
    y,
    line: { color, width: 2, dash },
    hovertemplate: `%{x}<br>${name} $%{y:.2f}<extra></extra>`,
  });
  return {
    data: [
      line("Raw close", bars.map((b) => b.close), COLORS.raw),
      line("Adjusted close", bars.map((b) => b.adjClose), COLORS.adjusted),
      line("Total return (rebased)", rebased(tr, bars[0]?.adjClose ?? 1), COLORS.total, "dot"),
      {
        type: "scatter",
        mode: "markers",
        name: "Ex-dates",
        x: actions.map((a) => a.exDate),
        y: actions.map((a) => closeOn.get(a.exDate) ?? null),
        text: actions.map(describe),
        marker: { size: 9, color: "#ffffff", line: { color: INK, width: 2 } },
        hovertemplate: "%{x}<br>%{text}<extra></extra>",
      },
    ],
    layout: {
      margin: { l: 56, r: 16, t: 8, b: 40 },
      height: 380,
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: MONO, size: 12, color: MUTED },
      hovermode: "x unified",
      hoverlabel: { font: { family: MONO, size: 12, color: INK } },
      legend: { orientation: "h", y: 1.08, x: 0, font: { family: MONO, size: 12, color: INK } },
      xaxis: { gridcolor: GRID, linecolor: LINE, tickfont: { family: MONO, size: 12, color: INK } },
      yaxis: { gridcolor: GRID, linecolor: LINE, zerolinecolor: LINE, tickprefix: "$", tickfont: { family: MONO, size: 12, color: INK } },
    },
    config: { responsive: true, displayModeBar: false, scrollZoom: false },
  };
}
