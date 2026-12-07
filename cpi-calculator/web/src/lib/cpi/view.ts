/**
 * Display helpers and the YoY chart spec (Plotly data + layout), kept pure
 * so they are tested without a browser.
 */
import type { YoyRow } from "./calc";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-09" → "Sep 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

/** A fraction as a percent string: 0.03738 → "3.74%". */
export const pct = (fraction: number | null, dp = 2) =>
  fraction === null ? "n/a" : `${(fraction * 100).toFixed(dp)}%`;

export const money = (x: number) =>
  x.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 });

const axisFont = { family: "IBM Plex Mono, monospace", size: 12, color: "#4a5565" };
export const COLOR = "#1d4ed8";

/** Chart windows: the last N years, or all (null). */
export const WINDOWS: { label: string; years: number | null }[] = [
  { label: "10Y", years: 10 },
  { label: "30Y", years: 30 },
  { label: "All", years: null },
];

/** 12-month change (%) by month over the last `years` years (all if null);
 * a missing year-ago month leaves a gap. The page rebuilds the spec when
 * the window changes, so the y axis fits the months shown. */
export function yoyChart(rows: YoyRow[], years: number | null = 30) {
  const asc = [...rows].sort((a, b) => a.month.localeCompare(b.month));
  const last = asc.length ? asc[asc.length - 1].month : "2000-01";
  const [ly, lm] = last.split("-").map(Number);
  const from = years === null ? "" : `${ly - years}-${String(lm).padStart(2, "0")}`;
  const shown = asc.filter((r) => r.month > from);
  const x = shown.map((r) => `${r.month}-01`);
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        name: "12-month change",
        x,
        y: shown.map((r) => (r.yoy === null ? null : Number((r.yoy * 100).toFixed(3)))),
        text: shown.map((r) => monthLabel(r.month)),
        hovertemplate: "%{text}<br>12-month change %{y:.1f}%<extra></extra>",
        connectgaps: false,
        line: { color: COLOR, width: 2 },
      },
    ],
    layout: {
      margin: { l: 56, r: 16, t: 12, b: 40 },
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: "IBM Plex Sans, system-ui, sans-serif", size: 13, color: "#0d1b2a" },
      showlegend: false,
      hovermode: "x",
      xaxis: {
        type: "date",
        gridcolor: "#eef0f3",
        tickfont: axisFont,
      },
      yaxis: {
        title: { text: "12-month change (%)" },
        gridcolor: "#eef0f3",
        zerolinecolor: "#9aa3af",
        tickfont: axisFont,
      },
    },
  };
}
