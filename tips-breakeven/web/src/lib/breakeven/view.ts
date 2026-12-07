/**
 * Display helpers and the two chart specs (Plotly data + layout), kept
 * pure so they are tested without a browser. Two charts rather than one
 * dual-axis chart: breakevens in basis points, yields in percent.
 */
import type { BreakevenRow } from "./breakeven";

export const COLORS = { nominal: "#c2410c", real: "#1d4ed8", breakeven: "#1d4ed8" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2036-01-15" → "15 Jan 2036". */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "2026-08" → "Aug 2026". */
export function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export const pct = (x: number, dp = 3) => `${x.toFixed(dp)}%`;
export const bp = (x: number) => `${(x * 100).toFixed(1)}`;

/** TIPS shorter than this are flagged: a few months of carry and seasonal
 * CPI swamp their real yield. */
export const SHORT_YEARS = 1;

const axisFont = { family: "IBM Plex Mono, monospace", size: 12, color: "#4a5565" };

function baseLayout(yTitle: string) {
  return {
    margin: { l: 56, r: 16, t: 12, b: 44 },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#ffffff",
    font: { family: "IBM Plex Sans, system-ui, sans-serif", size: 13, color: "#0d1b2a" },
    hovermode: "closest",
    xaxis: { title: { text: "TIPS maturity" }, type: "date", gridcolor: "#eef0f3", tickfont: axisFont },
    yaxis: { title: { text: yTitle }, gridcolor: "#eef0f3", zeroline: false, tickfont: axisFont },
    legend: { orientation: "h", x: 0, y: 1.08 },
  };
}

/** Breakeven (bp) by maturity; one series, so no legend. */
export function breakevenChart(rows: BreakevenRow[]) {
  return {
    data: [
      {
        type: "scatter",
        mode: "lines+markers",
        name: "Breakeven",
        x: rows.map((r) => r.maturity),
        y: rows.map((r) => Number(bp(r.breakeven))),
        text: rows.map((r) => `${r.cusip} ${r.coupon}% ${dateLabel(r.maturity)}`),
        hovertemplate: "%{text}<br>Breakeven %{y:.1f} bp<extra></extra>",
        line: { color: COLORS.breakeven, width: 2 },
        marker: { size: 8, color: COLORS.breakeven, line: { color: "#ffffff", width: 2 } },
      },
    ],
    layout: { ...baseLayout("Breakeven (bp)"), showlegend: false },
  };
}

/** Nominal (interpolated) and real yield (%) by TIPS maturity. */
export function yieldsChart(rows: BreakevenRow[]) {
  const x = rows.map((r) => r.maturity);
  const text = rows.map((r) => `${r.cusip} ${dateLabel(r.maturity)}`);
  const series = (name: string, y: number[], color: string) => ({
    type: "scatter",
    mode: "lines+markers",
    name,
    x,
    y,
    text,
    hovertemplate: `%{text}<br>${name} %{y:.3f}%<extra></extra>`,
    line: { color, width: 2 },
    marker: { size: 8, color, line: { color: "#ffffff", width: 2 } },
  });
  return {
    data: [
      series("Nominal yield (interpolated)", rows.map((r) => r.nominalYield), COLORS.nominal),
      series("TIPS real yield", rows.map((r) => r.realYield), COLORS.real),
    ],
    layout: baseLayout("Yield (%)"),
  };
}
