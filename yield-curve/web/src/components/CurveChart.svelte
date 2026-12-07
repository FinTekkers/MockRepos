<!-- A small SVG line chart for the curve: one or two lines (the selected
     date solid, the comparison date dashed), the benchmark yields as dots,
     and a crosshair tooltip. No chart library, so nothing to fetch. -->
<script context="module" lang="ts">
  import type { Point } from "$lib/curve/curve";
  export interface Line {
    label: string;
    points: Point[];
    color: string;
    dashed?: boolean;
  }
</script>

<script lang="ts">
  import { formatBp, formatPct, niceTicks } from "$lib/curve/format";
  export let lines: Line[];
  export let dots: { t: number; rate: number; label: string }[] = [];
  export let label: string;
  export let xTitle = "Years to maturity";

  const W = 760;
  const H = 340;
  const M = { top: 16, right: 20, bottom: 40, left: 56 };
  const iw = W - M.left - M.right;
  const ih = H - M.top - M.bottom;

  $: all = [...lines.flatMap((l) => l.points), ...dots];
  $: xMax = Math.max(...all.map((p) => p.t), 1);
  $: lo = Math.min(...all.map((p) => p.rate));
  $: hi = Math.max(...all.map((p) => p.rate));
  $: pad = Math.max((hi - lo) * 0.08, 0.0005);
  $: yTicks = niceTicks(lo - pad, hi + pad, 5);
  $: y0 = Math.min(yTicks[0], lo - pad);
  $: y1 = Math.max(yTicks[yTicks.length - 1], hi + pad);
  $: xTicks = niceTicks(0, xMax, 6).filter((t) => t <= xMax);
  $: x = (t: number) => M.left + (t / xMax) * iw;
  $: y = (r: number) => M.top + ih - ((r - y0) / (y1 - y0)) * ih;
  $: path = (pts: Point[]) => pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.rate).toFixed(1)}`).join("");

  let hover: number | null = null; // index into lines[0].points
  let svg: SVGSVGElement;

  function move(e: PointerEvent) {
    const box = svg.getBoundingClientRect();
    const t = (((e.clientX - box.left) / box.width) * W - M.left) / iw * xMax;
    const pts = lines[0]?.points ?? [];
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i].t - t) < Math.abs(pts[best].t - t)) best = i;
    hover = pts.length ? best : null;
  }
  $: hp = hover !== null ? lines[0]?.points[hover] : undefined;
  $: hoverRates = hp ? lines.map((l) => l.points.find((p) => Math.abs(p.t - hp!.t) < 1e-6)?.rate) : [];
</script>

<div class="wrap">
  <ul class="legend">
    {#each lines as l}
      <li><svg width="22" height="10" aria-hidden="true"><line x1="0" y1="5" x2="22" y2="5" stroke={l.color} stroke-width="2" stroke-dasharray={l.dashed ? "5 3" : undefined} /></svg>{l.label}</li>
    {/each}
    {#if dots.length}
      <li><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4" fill="var(--ink)" stroke="#fff" stroke-width="2" /></svg>Benchmark yields</li>
    {/if}
  </ul>
  <svg
    bind:this={svg}
    viewBox="0 0 {W} {H}"
    role="img"
    aria-label={label}
    data-testid="curve-chart"
    on:pointermove={move}
    on:pointerleave={() => (hover = null)}
  >
    {#each yTicks as v}
      <line class="grid" x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} />
      <text class="tick" x={M.left - 8} y={y(v) + 4} text-anchor="end">{(v * 100).toFixed(2)}%</text>
    {/each}
    {#each xTicks as t}
      <text class="tick" x={x(t)} y={H - M.bottom + 18} text-anchor="middle">{t}</text>
    {/each}
    <text class="axis" x={M.left + iw / 2} y={H - 4} text-anchor="middle">{xTitle}</text>
    {#each [...lines].reverse() as l}
      <path d={path(l.points)} fill="none" stroke={l.color} stroke-width="2" stroke-dasharray={l.dashed ? "6 4" : undefined} />
    {/each}
    {#each dots as d}
      <circle cx={x(d.t)} cy={y(d.rate)} r="4" fill="var(--ink)" stroke="#fff" stroke-width="2"><title>{d.label} {formatPct(d.rate)}</title></circle>
    {/each}
    {#if hp}
      <line class="cross" x1={x(hp.t)} x2={x(hp.t)} y1={M.top} y2={M.top + ih} />
      {#each lines as l, i}
        {#if hoverRates[i] !== undefined}
          <circle cx={x(hp.t)} cy={y(hoverRates[i] ?? 0)} r="4" fill={l.color} stroke="#fff" stroke-width="2" />
        {/if}
      {/each}
    {/if}
  </svg>
  {#if hp}
    <div class="tip" style="left: {(x(hp.t) / W) * 100}%" data-testid="chart-tip">
      <strong>{hp.t} y</strong>
      {#each lines as l, i}<span>{l.label}: {formatPct(hoverRates[i])}</span>{/each}
      {#if lines.length === 2 && hoverRates[0] !== undefined && hoverRates[1] !== undefined}
        <span>Change: {formatBp(((hoverRates[0] ?? 0) - (hoverRates[1] ?? 0)) * 10_000)} bp</span>
      {/if}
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
