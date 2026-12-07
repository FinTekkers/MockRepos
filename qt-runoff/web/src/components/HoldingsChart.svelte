<!-- The projected holdings path: Treasury holdings (par) at the as-of date
     and at the end of each month, stacked as coupons (base) and bills.
     Plain SVG; each month's column has a hover tooltip (<title>). Colours:
     the dataviz reference palette's first two categorical slots. -->
<script lang="ts">
  import type { RunoffRow, Split } from "$lib/runoff/runoff";
  import { monthLabel, usd } from "$lib/runoff/format";

  export let start: Split;
  export let rows: RunoffRow[];
  export let asOf: string;

  const W = 960;
  const H = 300;
  const M = { top: 12, right: 16, bottom: 28, left: 60 };

  $: points = [
    { label: asOf, bills: start.bills, coupons: start.coupons, total: start.bills + start.coupons },
    ...rows.map((r) => ({ label: monthLabel(r.month), ...r.holdings })),
  ];
  $: max = Math.max(1, ...points.map((p) => p.total));
  $: step = niceStep(max / 5);
  $: ticks = Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
  $: top = ticks[ticks.length - 1];
  $: dx = (W - M.left - M.right) / Math.max(1, points.length - 1);
  $: x = (i: number) => M.left + i * dx;
  $: y = (v: number) => M.top + (H - M.top - M.bottom) * (1 - v / top);
  $: area = (lo: (p: (typeof points)[number]) => number, hi: (p: (typeof points)[number]) => number) =>
    points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(hi(p))}`).join("") +
    points
      .map((p, i) => [p, i] as const)
      .reverse()
      .map(([p, i]) => `L${x(i)},${y(lo(p))}`)
      .join("") +
    "Z";
  $: line = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.total)}`).join("");

  function niceStep(raw: number): number {
    const p = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  }
</script>

<div class="legend" aria-hidden="true">
  <span><i class="swatch coupons"></i>Coupons (notes, bonds, TIPS, FRNs)</span>
  <span><i class="swatch bills"></i>Bills</span>
</div>
<svg viewBox="0 0 {W} {H}" role="img" aria-label="Projected Treasury holdings, {points.length - 1} months">
  {#each ticks as t}
    <line class="grid" x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} />
    <text class="axis" x={M.left - 8} y={y(t) + 4} text-anchor="end">{usd(t).replace(/\.00(?=[BT])/, "")}</text>
  {/each}
  <path class="coupons" d={area(() => 0, (p) => p.coupons)} />
  <path class="bills" d={area((p) => p.coupons, (p) => p.total)} />
  <path class="total" d={line} />
  {#each points as p, i}
    <g class="col" data-point={i}>
      <title>{p.label}: {usd(p.total)} (coupons {usd(p.coupons)}, bills {usd(p.bills)})</title>
      <rect class="hit" x={x(i) - dx / 2} y={M.top} width={dx} height={H - M.top - M.bottom} />
      <circle cx={x(i)} cy={y(p.total)} r="4" />
    </g>
    {#if i === 0 || (i < points.length && rows[i - 1]?.month.endsWith("-01"))}
      <text class="axis" x={x(i)} y={H - 8} text-anchor="middle">{i === 0 ? "start" : rows[i - 1].month.slice(0, 4)}</text>
    {/if}
  {/each}
  <line class="base" x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} />
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
    font-size: 13px;
    color: var(--muted);
    margin-bottom: 8px;
  }
  .swatch {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 6px;
    vertical-align: -1px;
  }
  .swatch.coupons {
    background: #2a78d6;
  }
  .swatch.bills {
    background: #eb6834;
  }
  path.coupons {
    fill: #2a78d6;
    fill-opacity: 0.85;
  }
  path.bills {
    fill: #eb6834;
    fill-opacity: 0.85;
    stroke: #ffffff;
    stroke-width: 2;
  }
  path.total {
    fill: none;
    stroke: var(--ink);
    stroke-width: 2;
  }
  .grid {
    stroke: #eef0f3;
  }
  .base {
    stroke: #9aa3af;
  }
  .axis {
    font-family: var(--mono);
    font-size: 11px;
    fill: var(--muted);
  }
  .hit {
    fill: transparent;
  }
  circle {
    fill: var(--ink);
    stroke: #ffffff;
    stroke-width: 2;
    opacity: 0;
  }
  .col:hover circle {
    opacity: 1;
  }
  .col:hover .hit {
    fill: rgba(13, 27, 42, 0.04);
  }
</style>
