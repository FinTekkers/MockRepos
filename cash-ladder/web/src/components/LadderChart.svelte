<!-- The ladder as a stacked bar chart: one bar per month, principal at the
     base, coupons on top. Each bar links to ?month=YYYY-MM, which drills the
     table below into that month; its <title> is the hover tooltip. Plain
     SVG, no chart library. Colours: the dataviz reference palette's first
     two categorical slots (blue, orange). -->
<script lang="ts">
  import type { LadderRow } from "$lib/ladder/cashflows";
  import { monthLabel, usd } from "$lib/ladder/format";

  export let rows: LadderRow[];
  export let selected: string;

  const W = 960;
  const H = 300;
  const M = { top: 12, right: 12, bottom: 28, left: 56 };
  const GAP = 2;

  $: max = Math.max(1, ...rows.map((r) => r.total));
  $: step = niceStep(max / 4);
  $: ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  $: top = Math.max(max, ticks[ticks.length - 1]);
  $: slot = (W - M.left - M.right) / Math.max(1, rows.length);
  $: barW = Math.max(1, slot - GAP);
  $: y = (v: number) => M.top + (H - M.top - M.bottom) * (1 - v / top);
  $: h = (v: number) => (H - M.top - M.bottom) * (v / top);

  function niceStep(raw: number): number {
    const p = 10 ** Math.floor(Math.log10(raw));
    return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  }
</script>

<div class="legend" aria-hidden="true">
  <span><i class="swatch principal"></i>Principal</span>
  <span><i class="swatch coupon"></i>Coupons</span>
</div>
<svg viewBox="0 0 {W} {H}" role="img" aria-label="Monthly cash flows: principal and coupons, {rows.length} months">
  {#each ticks as t}
    <line class="grid" x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} />
    <text class="axis" x={M.left - 8} y={y(t) + 4} text-anchor="end">{usd(t).replace(/\.00(?=[BT])/, "")}</text>
  {/each}
  {#each rows as r, i}
    {@const x = M.left + i * slot + GAP / 2}
    {@const pH = h(r.principal)}
    {@const cH = h(r.coupon)}
    <a href="?month={r.month}" data-sveltekit-noscroll data-month={r.month} class:selected={r.month === selected}>
      <title>{monthLabel(r.month)}: {usd(r.total)} (principal {usd(r.principal)}, coupons {usd(r.coupon)})</title>
      <rect class="hit" {x} y={M.top} width={slot} height={H - M.top - M.bottom} />
      {#if pH > 0}
        <rect class="principal" {x} y={y(r.principal)} width={barW} height={pH} />
      {/if}
      {#if cH > 0}
        <rect class="coupon" {x} y={y(r.total) } width={barW} height={Math.max(0, cH - (pH > 0 ? GAP : 0))} />
      {/if}
    </a>
    {#if r.month.endsWith("-01")}
      <text class="axis" x={x + barW / 2} y={H - 8} text-anchor="middle">{r.month.slice(0, 4)}</text>
    {/if}
  {/each}
  <line class="base" x1={M.left} x2={W - M.right} y1={y(0)} y2={y(0)} />
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: auto;
    --principal: #2a78d6;
    --coupon: #eb6834;
  }
  .legend {
    display: flex;
    gap: 20px;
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
  .swatch.principal,
  rect.principal {
    background: #2a78d6;
    fill: var(--principal);
  }
  .swatch.coupon,
  rect.coupon {
    background: #eb6834;
    fill: var(--coupon);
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
  a:hover .hit {
    fill: rgba(13, 27, 42, 0.05);
  }
  a.selected .hit {
    fill: rgba(29, 78, 216, 0.12);
  }
</style>
