<!-- Annual cash flow of the ladder as stacked SVG bars: principal (the
     maturing rung) under coupons, one bar per calendar year, with a hover
     tooltip. Sizes, ticks and styling follow yield-curve's CurveChart.svelte.
     No chart library, so nothing to fetch. -->
<script lang="ts">
  import type { YearFlow } from "$lib/ladder/ladder";
  import { niceTicks } from "$lib/curve/format";
  import { formatMoney } from "$lib/ladder/format";
  export let years: YearFlow[];
  export let label: string;

  const W = 760;
  const H = 320;
  const M = { top: 16, right: 20, bottom: 40, left: 72 };
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const PRINCIPAL = "#1d4ed8";
  const COUPONS = "#93b4f5";

  $: hi = Math.max(1, ...years.map((y) => y.total));
  $: yTicks = niceTicks(0, hi, 5);
  $: top = Math.max(yTicks[yTicks.length - 1], hi);
  $: slot = iw / Math.max(years.length, 1);
  $: bw = Math.min(48, slot * 0.7);
  $: x = (i: number) => M.left + slot * i + (slot - bw) / 2;
  $: y = (v: number) => M.top + ih - (v / top) * ih;
  $: every = Math.ceil(years.length / 12);

  let hover: number | null = null;
</script>

<div class="wrap">
  <ul class="legend">
    <li><span class="swatch" style="background: {PRINCIPAL}"></span>Principal</li>
    <li><span class="swatch" style="background: {COUPONS}"></span>Coupons</li>
  </ul>
  <svg viewBox="0 0 {W} {H}" role="img" aria-label={label} data-testid="cashflow-chart" on:pointerleave={() => (hover = null)}>
    {#each yTicks as v}
      <line class="grid" x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} />
      <text class="tick" x={M.left - 8} y={y(v) + 4} text-anchor="end">{formatMoney(v, true)}</text>
    {/each}
    {#each years as yf, i (yf.year)}
      <g role="presentation" on:pointerenter={() => (hover = i)}>
        <rect class="hit" x={M.left + slot * i} y={M.top} width={slot} height={ih} />
        <rect x={x(i)} y={y(yf.principal)} width={bw} height={y(0) - y(yf.principal)} fill={PRINCIPAL} />
        <rect x={x(i)} y={y(yf.total)} width={bw} height={y(yf.principal) - y(yf.total)} fill={COUPONS} />
      </g>
      {#if i % every === 0}
        <text class="tick" x={x(i) + bw / 2} y={H - M.bottom + 18} text-anchor="middle">{yf.year}</text>
      {/if}
    {/each}
  </svg>
  {#if hover !== null && years[hover]}
    <div class="tip" style="left: {((x(hover) + bw / 2) / W) * 100}%" data-testid="chart-tip">
      <strong>{years[hover].year}</strong>
      <span>Principal: {formatMoney(years[hover].principal)}</span>
      <span>Coupons: {formatMoney(years[hover].coupons)}</span>
      <span>Total: {formatMoney(years[hover].total)}</span>
    </div>
  {/if}
</div>

<style>
  .wrap {
    position: relative;
    min-width: 0;
  }
  svg[role="img"] {
    width: 100%;
    height: auto;
    display: block;
    touch-action: pan-y;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    margin: 0 0 6px;
    padding: 0;
    list-style: none;
    font-size: 13px;
    color: var(--muted);
  }
  .legend li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .swatch {
    width: 12px;
    height: 12px;
    border-radius: 2px;
  }
  .grid {
    stroke: var(--line);
    stroke-width: 1;
  }
  .hit {
    fill: transparent;
  }
  .tick {
    font-family: var(--mono);
    font-size: 12px;
    fill: var(--muted);
  }
  .tip {
    position: absolute;
    top: 30px;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 10px;
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 8px;
    font-family: var(--mono);
    font-size: 12px;
    color: var(--ink);
    pointer-events: none;
    white-space: nowrap;
  }
</style>
