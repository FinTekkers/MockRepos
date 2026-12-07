<!-- QT runoff (starter). What the SOMA Treasury holdings have maturing each
     month for 24 months, the runoff under a monthly redemption cap, the rest
     reinvested at auction, and the projected holdings path. The caps and the
     bills share are editable here; the projection reruns in the browser with
     the same pure functions the server uses. Data from ./+page.server.ts. -->
<script lang="ts">
  import type { RunoffPageData } from "$lib/server/runoff-page";
  import { capsFor, projectRunoff, summary } from "$lib/runoff/runoff";
  import { fromBillions, monthLabel, usd } from "$lib/runoff/format";
  import HoldingsChart from "../components/HoldingsChart.svelte";
  import RunoffTable from "../components/RunoffTable.svelte";

  export let data: RunoffPageData;

  const months = data.ok ? data.maturities.map((m) => m.month) : [];
  const fileCaps = () =>
    data.ok ? capsFor(months, data.assumptions.treasuryCap.perMonth, data.assumptions.treasuryCap.overrides) : [];
  let caps: number[] = fileCaps();
  let billsSharePct = data.ok ? data.assumptions.reinvestment.billsShare * 100 : 0;
  let allCaps = "";

  $: share = Math.min(1, Math.max(0, Number(billsSharePct) / 100 || 0));
  $: rows = data.ok ? projectRunoff(data.start, data.maturities, caps, share) : [];
  $: totals = data.ok ? summary(data.start, rows) : null;

  function setAll(dollars: number) {
    if (dollars >= 0) caps = months.map(() => dollars);
  }
  function reset() {
    caps = fileCaps();
    billsSharePct = data.ok ? data.assumptions.reinvestment.billsShare * 100 : 0;
  }
</script>

<svelte:head>
  <title>SOMA QT runoff · Fintekkers</title>
</svelte:head>

<header class="card intro">
  <h1>SOMA QT runoff</h1>
  {#if data.ok && totals}
    <p class="lede">
      {data.portfolio}, as of {data.asOf}: Treasury maturities for {monthLabel(months[0])} to {monthLabel(
        months[months.length - 1]
      )} against a monthly redemption cap. Runoff = min(maturing, cap); the rest is rolled over at auction. Holdings
      at par (TIPS without inflation compensation).
    </p>
    <dl>
      <div><dt>Holdings now</dt><dd>{usd(totals.start)}</dd></div>
      <div><dt>In 24 months</dt><dd data-testid="end">{usd(totals.end)}</dd></div>
      <div><dt>Maturing</dt><dd>{usd(totals.maturing)}</dd></div>
      <div><dt>Runoff</dt><dd data-testid="runoff">{usd(totals.runoff)}</dd></div>
      <div><dt>Reinvested</dt><dd>{usd(totals.reinvested)}</dd></div>
      <div><dt>Cap reached</dt><dd>{totals.capBinding} of {rows.length} months</dd></div>
    </dl>
  {:else if !data.ok}
    <p class="lede" role="alert">{data.error}</p>
  {/if}
</header>

{#if data.ok}
  <section class="card assumptions" aria-labelledby="assumptions-title">
    <div class="card-top">
      <h2 id="assumptions-title">Assumptions</h2>
      <span class="note">defaults from data/assumptions.json</span>
    </div>
    <div class="body">
      <p><strong>{data.assumptions.treasuryCap.label}.</strong> {data.assumptions.treasuryCap.basis}</p>
      <div class="controls">
        <span class="label">Cap, every month:</span>
        {#each data.assumptions.treasuryCap.presets as p}
          <button type="button" on:click={() => setAll(p.perMonth)}>{p.label}</button>
        {/each}
        <label>
          other ($B)
          <input type="number" min="0" step="0.5" bind:value={allCaps} aria-label="Cap for every month, $B" />
        </label>
        <button type="button" on:click={() => setAll(fromBillions(allCaps))}>Apply</button>
      </div>
      <div class="controls">
        <label>
          <span class="label">Reinvested into bills (%):</span>
          <input type="number" min="0" max="100" step="5" bind:value={billsSharePct} aria-label="Bills share of reinvestment, %" />
        </label>
        <span class="muted">{data.assumptions.reinvestment.basis}</span>
      </div>
      <div class="controls"><button type="button" on:click={reset}>Reset to the file's values</button></div>
    </div>
  </section>

  <section class="card" aria-labelledby="chart-title">
    <div class="card-top">
      <h2 id="chart-title">Projected Treasury holdings</h2>
      <span class="note">par, end of month</span>
    </div>
    <div class="plot"><HoldingsChart start={data.start} {rows} asOf={data.asOf} /></div>
  </section>

  <RunoffTable {rows} maturities={data.maturities} bind:caps />
{/if}

<style>
  .intro {
    padding: 22px;
  }
  h1 {
    margin: 0 0 8px;
    font-size: 28px;
    font-weight: 700;
  }
  .lede {
    margin: 0 0 16px;
    color: var(--muted);
    font-size: 15px;
    line-height: 1.5;
  }
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 16px 32px;
    margin: 0;
  }
  dt {
    font-size: 13px;
    color: var(--muted);
  }
  dd {
    margin: 4px 0 0;
    font-family: var(--mono);
    font-size: 16px;
    font-weight: 500;
  }
  .plot {
    padding: 16px 22px 18px;
  }
  .assumptions .body {
    padding: 16px 22px 18px;
    font-size: 14px;
    line-height: 1.5;
  }
  .assumptions p {
    margin: 0 0 12px;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 10px;
    margin-bottom: 10px;
  }
  .label {
    font-weight: 600;
  }
  .muted {
    color: var(--muted);
    font-size: 13px;
  }
  button {
    font-family: var(--sans);
    font-size: 13px;
    color: var(--accent);
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 4px 10px;
    cursor: pointer;
  }
  button:hover {
    border-color: var(--accent);
  }
  input {
    width: 6em;
    font-family: var(--mono);
    font-size: 13px;
    padding: 4px 6px;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
</style>
