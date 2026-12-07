<!-- One Plotly chart. Adapted from MockRepos sigma-moves'
     PlotlyChart.svelte: Plotly loads in the browser only, on mount, from
     plotly.js-dist in node_modules (no CDN); the server render is the empty
     box. The range-refit logic (sigma-moves' charts.ts) is dropped: this
     chart's x axis is maturity, not a time window. -->
<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  export let data: unknown[];
  export let layout: Record<string, unknown>;
  /** The chart's accessible name: what it shows, in words. */
  export let label: string;
  export let testid: string;

  let el: HTMLDivElement | undefined;
  let Plotly: any = null;
  let failed = false;

  onMount(async () => {
    try {
      const mod: any = await import("plotly.js-dist");
      Plotly = mod.default ?? mod;
    } catch {
      failed = true;
    }
  });

  $: if (Plotly && el) {
    const touch = window.matchMedia?.("(pointer: coarse)").matches;
    Plotly.react(el, data, touch ? { ...layout, dragmode: false } : layout, {
      displaylogo: false,
      responsive: true,
      modeBarButtonsToRemove: ["select2d", "lasso2d"],
    });
  }

  onDestroy(() => {
    if (Plotly && el) Plotly.purge(el);
  });
</script>

{#if failed}
  <p class="status">Unavailable: the chart could not be loaded.</p>
{:else}
  <div class="chart">
    <div bind:this={el} role="img" aria-label={label} data-testid={testid} class="plot" />
    {#if !Plotly}
      <p class="loading" aria-hidden="true">Loading chart…</p>
    {/if}
  </div>
{/if}

<style>
  .chart {
    position: relative;
    min-width: 0;
  }
  .plot {
    width: 100%;
    height: 340px;
  }
  .loading {
    position: absolute;
    inset: 0;
    margin: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--muted);
  }
  .status {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--muted);
  }
</style>
