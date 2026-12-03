<!-- /free/sigma-moves (US-341): how unusual each day's move is, the daily
     return in standard deviations of the previous 100 daily returns, for
     each fund in SIGMA_TICKERS. The server load (./+page.server.ts) reads the
     closes from the mock gRPC server and computes each fund's [date, σ]
     series; the fund and range buttons only pick from it. US-360: the server
     sends one series per method (EWMA by default, or the trailing 100 days);
     the method buttons pick one and keep it in ?method=100d. No σ maths here.
     MockRepos: copied from ui-service unchanged apart from import paths; the
     Free data explorer shell (nav, header, request band, footer) is left out
     (./+layout.svelte keeps only the theme and the content column). -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import SigmaPanel from "../components/sigma/SigmaPanel.svelte";
  import ChopPanel from "../components/sigma/ChopPanel.svelte";
  import type { ChopSection } from "$lib/free/chop";
  import { dateLabel } from "$lib/free/etf";
  import {
    DEFAULT_METHOD,
    DEFAULT_RANGE,
    SIGMA_BAND,
    SIGMA_BASIS,
    SIGMA_COMPARES,
    SIGMA_FORMULA,
    SIGMA_FORMULA_EWMA,
    SIGMA_INTRO,
    SIGMA_METHODS,
    SIGMA_NOT_PROBABILITY_REASON,
    SIGMA_RANGES,
    SIGMA_RETURNS,
    SIGMA_SOURCE_EWMA,
    countOutside,
    daysLabel,
    inRange,
    parseMethod,
    sigmaLabel,
    topOutliers,
    type SigmaMethod,
    type SigmaPageData,
    type SigmaPoint,
    type SigmaRange,
  } from "$lib/free/sigma";

  // US-367: the chop panel's section; the route's load always sets it.
  export let data: SigmaPageData & { chop?: ChopSection };

  let ticker = data.funds[0]?.ticker ?? "";
  let range: SigmaRange = DEFAULT_RANGE;

  $: method = parseMethod($page.url.searchParams.get("method"));
  $: fund = data.funds.find((f) => f.ticker === ticker) ?? data.funds[0];
  $: series = fund?.series[method];
  $: all = series?.ok
    ? series.data.map(([date, sigma]): SigmaPoint => ({ date, sigma }))
    : [];
  $: points = inRange(all, range);
  $: outliers = topOutliers(points);
  $: latest = points.length ? points[points.length - 1] : null;
  $: outside = countOutside(points);

  /** The default method drops the parameter; 100d sets it. */
  function chooseMethod(next: SigmaMethod): void {
    const url = new URL($page.url);
    if (next === DEFAULT_METHOD) url.searchParams.delete("method");
    else url.searchParams.set("method", next);
    goto(`${url.pathname}${url.search}`, {
      keepFocus: true,
      noScroll: true,
      replaceState: true,
    });
  }
</script>

<svelte:head>
  <title>Sigma moves · Free data explorer · Fintekkers</title>
</svelte:head>

<!-- 1. Narrative, the controls and the summary line -->
<article class="card narrative" aria-labelledby="sigma-title">
  <h2 id="sigma-title" class="section-title">Sigma moves</h2>
  <p>
    How unusual was a fund's move today? Each day's return is divided by
    {SIGMA_INTRO[method]}. A 2% day is ordinary for a leveraged fund and rare
    for a broad index fund: in standard deviations, both are measured against
    their own recent past. Days beyond ±{SIGMA_BAND}σ are unusual.
  </p>

  <div class="controls">
    <div class="group" role="group" aria-label="Fund">
      {#each data.funds as f (f.ticker)}
        <button
          type="button"
          class="toggle"
          aria-pressed={f.ticker === fund?.ticker}
          on:click={() => (ticker = f.ticker)}>{f.ticker}</button
        >
      {/each}
    </div>
    <div class="group" role="group" aria-label="Range">
      {#each SIGMA_RANGES as r}
        <button
          type="button"
          class="toggle"
          aria-pressed={r === range}
          on:click={() => (range = r)}>{r}</button
        >
      {/each}
    </div>
    <div class="group" role="group" aria-label="Method">
      {#each SIGMA_METHODS as m (m.id)}
        <button
          type="button"
          class="toggle"
          aria-pressed={m.id === method}
          on:click={() => chooseMethod(m.id)}>{m.label}</button
        >
      {/each}
    </div>
  </div>

  {#if series && !series.ok}
    <p class="status">{series.message}</p>
  {:else if latest}
    <p class="summary" data-testid="sigma-summary">
      Latest: {sigmaLabel(latest.sigma)} on {dateLabel(latest.date)}. {daysLabel(
        outside
      )} in this range fell outside ±{SIGMA_BAND}σ.
    </p>
  {/if}
</article>

<!-- 2. The selected fund's chart and its largest moves -->
{#if fund && series}
  <SigmaPanel {fund} {series} {range} {points} {outliers} />
{/if}

<!-- US-367: how choppy the market is, SPY only; US-369: its own range -->
{#if data.chop}
  <ChopPanel chop={data.chop} />
{/if}

<!-- 3. Method note -->
<section aria-labelledby="sigma-note-title" class="card block">
  <h2 id="sigma-note-title" class="panel-title">Method</h2>
  <div class="note" data-testid="sigma-note">
    {#if method === "ewma"}
      <p>{SIGMA_FORMULA_EWMA}</p>
      <p>{SIGMA_SOURCE_EWMA}</p>
    {:else}
      <p>{SIGMA_FORMULA}</p>
    {/if}
    <p>{SIGMA_RETURNS}</p>
    <p>{SIGMA_BASIS}</p>
    <p>{SIGMA_COMPARES[method]} {SIGMA_NOT_PROBABILITY_REASON}</p>
  </div>
</section>

<style>
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .section-title {
    margin: 0;
    font-weight: 700;
    font-size: clamp(24px, 2.6vw, 30px);
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
  }
  .narrative {
    padding: clamp(24px, 4vw, 40px);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .narrative p {
    margin: 0;
    max-width: 72ch;
    font-size: 17px;
    line-height: 1.65;
    color: #33404f;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 24px;
  }
  .group {
    display: inline-flex;
    flex-wrap: wrap;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .toggle {
    min-width: 56px;
    padding: 8px 14px;
    border: 0;
    border-right: 1px solid var(--line);
    background: #f0f2f5;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    cursor: pointer;
  }
  .toggle:last-child {
    border-right: 0;
  }
  .toggle[aria-pressed="true"] {
    background: #ffffff;
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
    font-weight: 500;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .narrative .status,
  .status {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .block {
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .note {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
</style>
