<!-- A small SVG time-series chart for the spread history: one line per
     series (values in basis points) over dates, with a crosshair tooltip.
     Adapted from yield-curve's CurveChart.svelte: same sizes, ticks and
     styling; the x axis is dates (evenly spaced by trading day). No chart
     library, so nothing to fetch. -->
<script context="module" lang="ts">
  export interface Series {
    label: string;
    color: string;
    dashed?: boolean;
    /** One value per date, in basis points. */
    values: number[];
  }
</script>

<script lang="ts">
  import { dateLabel, niceTicks } from "$lib/curve/format";
  export let dates: string[];
  export let series: Series[];
  export let label: string;

  const W = 760;
  const H = 340;
  const M = { top: 16, right: 20, bottom: 40, left: 64 };
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;

  $: all = series.flatMap((s) => s.values);
  $: lo = Math.min(...all);
  $: hi = Math.max(...all);
  $: pad = Math.max((hi - lo) * 0.08, 5);
  $: yTicks = niceTicks(lo - pad, hi + pad, 5);
  $: y0 = Math.min(yTicks[0], lo - pad);
  $: y1 = Math.max(yTicks[yTicks.length - 1], hi + pad);
  $: n = Math.max(dates.length - 1, 1);
  $: x = (i: number) => M.left + (i / n) * iw;
  $: y = (v: number) => M.top + ih - ((v - y0) / (y1 - y0)) * ih;
  $: path = (vs: number[]) => vs.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  // First trading day of each month as x ticks, dropping one that would
  // crowd the previous label (a month with only a few days shown).
  $: xTicks = dates
    .map((d, i) => ({ d, i }))
    .filter(({ d, i }) => i === 0 || d.slice(0, 7) !== dates[i - 1].slice(0, 7))
    .filter((t, k, all) => k === all.length - 1 || all[k + 1].i - t.i >= n / 10);

  let hover: number | null = null;
  let svg: SVGSVGElement;
  function move(e: PointerEvent) {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    hover = dates.length ? Math.min(dates.length - 1, Math.max(0, Math.round(((px - M.left) / iw) * n))) : null;
  }
</script>

<div class="wrap">
  <ul class="legend">
    {#each series as s}
      <li><svg width="22" height="10" aria-hidden="true"><line x1="0" y1="5" x2="22" y2="5" stroke={s.color} stroke-width="2" stroke-dasharray={s.dashed ? "5 3" : undefined} /></svg>{s.label}</li>
    {/each}
  </ul>
  <svg
    bind:this={svg}
    viewBox="0 0 {W} {H}"
    role="img"
    aria-label={label}
    data-testid="spread-chart"
    on:pointermove={move}
    on:pointerleave={() => (hover = null)}
  >
    {#each yTicks as v}
      <line class="grid" x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} />
      <text class="tick" x={M.left - 8} y={y(v) + 4} text-anchor="end">{v.toFixed(0)}</text>
    {/each}
    {#each xTicks as t}
      <text class="tick" x={x(t.i)} y={H - M.bottom + 18} text-anchor="middle">{dateLabel(t.d).slice(dateLabel(t.d).indexOf(" ") + 1)}</text>
    {/each}
    <text class="axis" x={14} y={M.top + ih / 2} text-anchor="middle" transform="rotate(-90 14 {M.top + ih / 2})">bp</text>
    {#each series as s}
      <path d={path(s.values)} fill="none" stroke={s.color} stroke-width="2" stroke-dasharray={s.dashed ? "6 4" : undefined} />
    {/each}
    {#if hover !== null}
      <line class="cross" x1={x(hover)} x2={x(hover)} y1={M.top} y2={M.top + ih} />
      {#each series as s}
        <circle cx={x(hover)} cy={y(s.values[hover])} r="4" fill={s.color} stroke="#fff" stroke-width="2" />
      {/each}
    {/if}
  </svg>
  {#if hover !== null}
    <div class="tip" style="left: {(x(hover) / W) * 100}%" data-testid="chart-tip">
      <strong>{dateLabel(dates[hover])}</strong>
      {#each series as s}<span>{s.label}: {s.values[hover].toFixed(1)} bp</span>{/each}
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
  .grid {
    stroke: var(--line);
    stroke-width: 1;
  }
  .cross {
    stroke: var(--muted);
    stroke-width: 1;
  }
  .tick,
  .axis {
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
