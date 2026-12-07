<!-- Growth of $10,000 since inception: the portfolio (by its time-weighted
     return) against the benchmark, as an inline SVG (no chart library).
     Dashed lines mark the external cash flows, which TWR leaves out. -->
<script lang="ts">
  import type { GrowthPoint } from "./performance";
  import { money, monthLabel, niceTicks, dateLabel } from "./format";

  export let points: GrowthPoint[];
  export let flowDates: string[] = [];
  export let benchmark = "SPY";

  const W = 900;
  const H = 320;
  const M = { top: 12, right: 16, bottom: 28, left: 64 };

  $: values = points.flatMap((p) => [p.portfolio, p.benchmark]);
  $: lo = Math.min(...values);
  $: hi = Math.max(...values);
  $: pad = (hi - lo) * 0.05 || 1;
  $: yTicks = niceTicks(lo - pad, hi + pad, 5);
  $: y0 = Math.min(lo - pad, yTicks[0]);
  $: y1 = Math.max(hi + pad, yTicks[yTicks.length - 1]);
  $: x = (i: number) => M.left + (i / Math.max(points.length - 1, 1)) * (W - M.left - M.right);
  $: y = (v: number) => M.top + (1 - (v - y0) / (y1 - y0)) * (H - M.top - M.bottom);
  $: line = (key: "portfolio" | "benchmark") => points.map((p, i) => `${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");
  $: monthStarts = points
    .map((p, i) => ({ i, d: p.date }))
    .filter(({ i, d }) => i > 0 && d.slice(0, 7) !== points[i - 1].date.slice(0, 7))
    .filter((_, k, all) => all.length <= 8 || k % Math.ceil(all.length / 8) === 0);
  $: flows = flowDates.map((d) => points.findIndex((p) => p.date === d)).filter((i) => i > 0);
  $: last = points[points.length - 1];
</script>

<figure class="chart">
  <svg viewBox="0 0 {W} {H}" role="img" aria-label="Growth of $10,000: portfolio vs {benchmark}" data-testid="growth-chart">
    {#each yTicks as t}
      <line class="grid" x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} />
      <text class="axis" x={M.left - 8} y={y(t) + 4} text-anchor="end">{money(t).replace(".00", "")}</text>
    {/each}
    {#each monthStarts as m}
      <text class="axis" x={x(m.i)} y={H - 8} text-anchor="middle">{monthLabel(m.d)}</text>
    {/each}
    {#each flows as i}
      <line class="flow" x1={x(i)} x2={x(i)} y1={M.top} y2={H - M.bottom}><title>Cash flow {dateLabel(points[i].date)}</title></line>
    {/each}
    <polyline class="bench" points={line("benchmark")} />
    <polyline class="port" points={line("portfolio")} />
  </svg>
  {#if last}
    <figcaption>
      <span class="key port-key"></span> Portfolio {money(last.portfolio)}
      <span class="key bench-key"></span> {benchmark} {money(last.benchmark)}
      <span class="key flow-key"></span> external cash flow
    </figcaption>
  {/if}
</figure>

<style>
  .chart {
    margin: 0;
  }
  svg {
    width: 100%;
    height: auto;
    display: block;
  }
  .grid {
    stroke: var(--line);
    stroke-width: 1;
  }
  .axis {
    font-family: var(--mono);
    font-size: 12px;
    fill: var(--muted);
  }
  polyline {
    fill: none;
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .port {
    stroke: var(--accent);
  }
  .bench {
    stroke: #9aa3ae;
  }
  .flow {
    stroke: #c2410c;
    stroke-dasharray: 4 4;
    stroke-width: 1;
  }
  figcaption {
    font-family: var(--mono);
    font-size: 13px;
    color: var(--muted);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
  }
  .key {
    display: inline-block;
    width: 18px;
    height: 0;
    border-top: 2px solid;
    margin-left: 8px;
  }
  .port-key {
    border-color: var(--accent);
  }
  .bench-key {
    border-color: #9aa3ae;
  }
  .flow-key {
    border-top: 1px dashed #c2410c;
  }
</style>
