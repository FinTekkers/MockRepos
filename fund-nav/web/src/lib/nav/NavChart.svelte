<!-- NAV per share by NAV date as an inline SVG (no chart library), adapted
     from portfolio-performance's GrowthChart. Dots mark dealing days; a
     second, dashed line shows the dealing price on swung days. -->
<script lang="ts">
  import type { NavRow } from "./nav";
  import { monthLabel, niceTicks, dateLabel } from "./format";

  export let rows: NavRow[];

  const W = 900;
  const H = 300;
  const M = { top: 12, right: 16, bottom: 28, left: 64 };

  $: vals = rows.flatMap((r) => [Number(r.navPerShare), Number(r.dealingPrice)]);
  $: lo = Math.min(...vals);
  $: hi = Math.max(...vals);
  $: pad = (hi - lo) * 0.05 || 1;
  $: yTicks = niceTicks(lo - pad, hi + pad, 5);
  $: y0 = Math.min(lo - pad, yTicks[0]);
  $: y1 = Math.max(hi + pad, yTicks[yTicks.length - 1]);
  $: x = (i: number) => M.left + (i / Math.max(rows.length - 1, 1)) * (W - M.left - M.right);
  $: y = (v: number) => M.top + (1 - (v - y0) / (y1 - y0)) * (H - M.top - M.bottom);
  $: line = rows.map((r, i) => `${x(i).toFixed(1)},${y(Number(r.navPerShare)).toFixed(1)}`).join(" ");
  $: monthStarts = rows.map((r, i) => ({ i, d: r.date })).filter(({ i, d }) => i > 0 && d.slice(0, 7) !== rows[i - 1].date.slice(0, 7));
  $: dealing = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.subscriptions !== "0.00" || r.redemptions !== "0.00");
</script>

<figure class="chart">
  <svg viewBox="0 0 {W} {H}" role="img" aria-label="NAV per share" data-testid="nav-chart">
    {#each yTicks as t}
      <line class="grid" x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} />
      <text class="axis" x={M.left - 8} y={y(t) + 4} text-anchor="end">{t.toFixed(2)}</text>
    {/each}
    {#each monthStarts as m}
      <text class="axis" x={x(m.i)} y={H - 8} text-anchor="middle">{monthLabel(m.d)}</text>
    {/each}
    <polyline class="nav" points={line} />
    {#each dealing as { r, i }}
      {#if r.swung}
        <line class="swing" x1={x(i)} x2={x(i)} y1={y(Number(r.navPerShare))} y2={y(Number(r.dealingPrice))} />
      {/if}
      <circle class="deal" class:swung={r.swung} cx={x(i)} cy={y(Number(r.dealingPrice))} r="4">
        <title>{dateLabel(r.date)}: NAV/share {r.navPerShare}, dealt at {r.dealingPrice}{r.swung ? ` (swung ${r.swung})` : ""}</title>
      </circle>
    {/each}
  </svg>
  <figcaption>
    <span class="key nav-key"></span> NAV per share
    <span class="dot"></span> dealing day (dealing price)
    <span class="dot swung-dot"></span> swung price
  </figcaption>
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
  .nav {
    fill: none;
    stroke: var(--accent);
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .deal {
    fill: #ffffff;
    stroke: var(--accent);
    stroke-width: 2;
  }
  .deal.swung {
    fill: #c2410c;
    stroke: #c2410c;
  }
  .swing {
    stroke: #c2410c;
    stroke-width: 1.5;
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
    border-top: 2px solid var(--accent);
    margin-left: 8px;
  }
  .dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    border: 2px solid var(--accent);
    margin-left: 8px;
  }
  .swung-dot {
    background: #c2410c;
    border-color: #c2410c;
  }
</style>
