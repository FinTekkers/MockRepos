<!-- MockRepos options-pricer: copied from var-calculator (PlotSpec now from
     $lib/options/charts). One Plotly chart. Adapted from tech-vs-sp500's PlotlyChart.svelte:
     Plotly (plotly.js-dist from node_modules) loads in the browser only, on
     mount, so the server render is the empty box. The y-axis refit on zoom
     was dropped: these charts have no range buttons. -->
<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import type { PlotSpec } from "$lib/options/charts";

  export let spec: PlotSpec;
  /** The chart's accessible name: what it shows, in words. */
  export let label: string;
  export let testid: string;
  export let height = 320;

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

  $: if (Plotly && el) Plotly.react(el, spec.data, spec.layout, spec.config);

  onDestroy(() => {
    if (Plotly && el) Plotly.purge(el);
  });
</script>

{#if failed}
  <p class="status">Unavailable: the chart could not be loaded.</p>
{:else}
  <div class="chart">
    <div bind:this={el} role="img" aria-label={label} data-testid={testid} class="plot" style="height: {height}px" />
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
    line-height: 1.5;
    color: var(--muted);
  }
</style>
