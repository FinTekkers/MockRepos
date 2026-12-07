<!-- CPI calculator starter: what an amount in one month is worth in
     another month's dollars, cumulative and annualised inflation between
     them, and the 12-month (YoY) change chart and table. The server load
     brings every CPI-U NSA monthly level; every number here comes from
     $lib/cpi/calc, recomputed in the browser when the form changes.
     Styling follows the other MockRepos pages (ft-theme tokens, cards,
     mono toggles and tables). -->
<script lang="ts">
  import PlotlyChart from "../components/PlotlyChart.svelte";
  import { addMonths, blsPct, convert, toSeries, yoyTable } from "$lib/cpi/calc";
  import type { CpiPageData } from "$lib/cpi/types";
  import { WINDOWS, monthLabel, money, pct, yoyChart } from "$lib/cpi/view";

  export let data: CpiPageData;

  const first = data.months[0]?.month ?? "";
  const latest = data.months.at(-1)?.month ?? "";
  const series = toSeries(data.months);
  const allRows = yoyTable(data.months);
  const years = [...new Set(data.months.map((m) => m.month.slice(0, 4)))].reverse();

  let amount = 100;
  let from = latest ? addMonths(latest, -120) : "";
  let to = latest;
  let windowYears: number | null = 30;
  let tableYear = "last24";

  $: result = convert(series, Number(amount), from, to);
  $: chart = yoyChart(allRows, windowYears);
  $: tableRows =
    tableYear === "last24" ? allRows.slice(0, 24) : allRows.filter((r) => r.month.startsWith(tableYear));
  $: latestYoy = allRows.find((r) => r.yoy !== null);
</script>

<svelte:head>
  <title>CPI calculator · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="cpi-title">
  <h2 id="cpi-title" class="section-title">CPI inflation calculator</h2>
  <p>
    CPI-U, all items, US city average, not seasonally adjusted (BLS series
    {data.seriesId}, 1982–84 = 100), from FinTekkers' recorded monthly
    levels{#if first}, {monthLabel(first)} to {monthLabel(latest)}{/if}.
  </p>
  {#if data.error}
    <p class="status" role="alert">Unavailable: {data.error}</p>
  {:else}
    {#if latestYoy}
      <p class="status" data-testid="latest">
        Latest 12-month change: {blsPct(latestYoy.yoy ?? 0).toFixed(1)}% to {monthLabel(latestYoy.month)}
        (index {latestYoy.index.toFixed(3)}).
      </p>
    {/if}
    <form class="controls" on:submit|preventDefault>
      <label class="field">
        <span>Amount ($)</span>
        <input type="number" min="0" step="0.01" bind:value={amount} data-testid="amount" />
      </label>
      <label class="field">
        <span>In</span>
        <input type="month" min={first} max={latest} bind:value={from} data-testid="from" />
      </label>
      <label class="field">
        <span>Worth in</span>
        <input type="month" min={first} max={latest} bind:value={to} data-testid="to" />
      </label>
    </form>
    {#if result.ok}
      <p class="summary" data-testid="result">
        {money(result.amount)} in {monthLabel(result.from)} = {money(result.value)} in {monthLabel(result.to)}
      </p>
      <dl class="facts">
        <div><dt>Cumulative inflation</dt><dd data-testid="cumulative">{pct(result.cumulative)}</dd></div>
        <div>
          <dt>Annualised</dt>
          <dd data-testid="annualised">
            {pct(result.annualised)}{#if result.annualised !== null}{" "}a year over {result.months} months{/if}
          </dd>
        </div>
        <div><dt>CPI-U</dt><dd>{result.fromIndex.toFixed(3)} → {result.toIndex.toFixed(3)}</dd></div>
      </dl>
    {:else}
      <p class="status" data-testid="result-error">{result.error}</p>
    {/if}
    {#if data.gaps.length}
      <p class="status">
        No reading for {data.gaps.map(monthLabel).join(", ")} (BLS did not publish October 2025);
        figures that need it show n/a.
      </p>
    {/if}
  {/if}
</article>

<section class="card block" aria-labelledby="chart-title">
  <div class="head">
    <h3 id="chart-title" class="panel-title">12-month change</h3>
    <div class="group" role="group" aria-label="Chart window">
      {#each WINDOWS as w}
        <button
          type="button"
          class="toggle"
          aria-pressed={windowYears === w.years}
          on:click={() => (windowYears = w.years)}>{w.label}</button
        >
      {/each}
    </div>
  </div>
  <PlotlyChart
    data={chart.data}
    layout={chart.layout}
    label="CPI-U 12-month percent change by month"
    testid="yoy-chart"
  />
</section>

<section class="card block" aria-labelledby="table-title">
  <div class="head">
    <h3 id="table-title" class="panel-title">Year over year</h3>
    <label class="field inline">
      <span>Show</span>
      <select bind:value={tableYear} data-testid="table-year">
        <option value="last24">Last 24 months</option>
        {#each years as y}<option value={y}>{y}</option>{/each}
      </select>
    </label>
  </div>
  <div class="table-wrap">
    <table data-testid="yoy-table">
      <thead>
        <tr>
          <th>Month</th>
          <th class="num">CPI-U</th>
          <th class="num">1-month</th>
          <th class="num">12-month</th>
          <th class="num">12-month (BLS rounding)</th>
        </tr>
      </thead>
      <tbody>
        {#each tableRows as r (r.month)}
          <tr>
            <td>{monthLabel(r.month)}</td>
            <td class="num">{r.index.toFixed(3)}</td>
            <td class="num">{pct(r.mom)}</td>
            <td class="num">{pct(r.yoy, 3)}</td>
            <td class="num">{r.yoy === null ? "n/a" : `${blsPct(r.yoy).toFixed(1)}%`}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <div class="note">
    <p>
      Changes are computed from the unrounded index levels, as BLS does, and
      are not seasonally adjusted. n/a: the month a year (or a month)
      earlier has no reading.
    </p>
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
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
    font-weight: 500;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .narrative .status {
    font-family: var(--mono);
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px 16px;
  }
  .field {
    display: inline-flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: var(--muted);
  }
  .field.inline {
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }
  select,
  input {
    padding: 7px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
  }
  .facts {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 12px 32px;
  }
  .facts dt {
    font-size: 13px;
    color: var(--muted);
  }
  .facts dd {
    margin: 2px 0 0;
    font-family: var(--mono);
    font-size: 16px;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .group {
    display: inline-flex;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .toggle {
    min-width: 48px;
    padding: 8px 12px;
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
  .block {
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--mono);
    font-size: 14px;
  }
  th,
  td {
    padding: 8px 10px;
    border-bottom: 1px solid var(--line);
    text-align: left;
    white-space: nowrap;
  }
  th {
    font-family: var(--sans);
    font-weight: 600;
    color: var(--muted);
  }
  .num {
    text-align: right;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
