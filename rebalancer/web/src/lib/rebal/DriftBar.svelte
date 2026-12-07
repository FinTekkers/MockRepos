<!-- One drift bar: a horizontal bar from 0 to the drift, with the band's
     edges as dashed ticks. `scale` is the drift that fills half the width,
     shared by every row so bars compare. Colour follows the breach, and the
     number is always printed beside the bar, so colour is never the only
     cue. -->
<script lang="ts">
  export let drift: number;
  /** The band's half-width for this row, in weight (Infinity: none). */
  export let edge: number;
  export let scale: number;
  export let breach: boolean;
  export let label: string;

  const W = 200;
  $: x = (v: number) => W / 2 + (Math.max(-scale, Math.min(scale, v)) / scale) * (W / 2);
  $: x0 = Math.min(x(0), x(drift));
  $: x1 = Math.max(x(0), x(drift));
</script>

<svg viewBox="0 0 {W} 18" preserveAspectRatio="none" role="img" aria-label={label} class="bar">
  <rect x="0" y="0" width={W} height="18" fill="#f5f6f8" />
  {#if Number.isFinite(edge) && edge <= scale}
    <line x1={x(-edge)} x2={x(-edge)} y1="0" y2="18" class="edge" />
    <line x1={x(edge)} x2={x(edge)} y1="0" y2="18" class="edge" />
  {/if}
  <rect x={x0} y="4" width={Math.max(x1 - x0, 0.5)} height="10" class:breach class="fill" />
  <line x1={W / 2} x2={W / 2} y1="0" y2="18" class="zero" />
</svg>

<style>
  .bar {
    display: block;
    width: 100%;
    min-width: 120px;
    height: 18px;
  }
  .fill {
    fill: #2a78d6;
  }
  .fill.breach {
    fill: #c2410c;
  }
  .edge {
    stroke: #4a5565;
    stroke-width: 1.5;
    stroke-dasharray: 3 2;
    vector-effect: non-scaling-stroke;
  }
  .zero {
    stroke: #0d1b2a;
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
</style>
