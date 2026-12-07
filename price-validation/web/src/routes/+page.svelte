<!-- Price-validation starter: data-quality checks on recorded price series.
     The server load (+page.server.ts) brings the recorded series, the
     holiday calendars and the synthetic FedInvest case; every exception
     here comes from runChecks ($lib/pv/checks.ts), recomputed in the browser
     when a threshold or the scenario changes. Styling follows the other
     MockRepos pages (ft-theme tokens, cards, mono toggles). -->
<script lang="ts">
  import PlotlyChart from "../components/PlotlyChart.svelte";
  import { RULE_LABELS, SEVERITY_ORDER, countBySeverity, runChecks, thresholdProblems } from "$lib/pv/checks";
  import { applyScenario, markScenario, scenarios, type ScenarioId } from "$lib/pv/scenarios";
  import { SEVERITY_STYLE, seriesSpec } from "$lib/pv/charts";
  import { dateLabel, value } from "$lib/pv/format";
  import type { Severity, Thresholds, ValidationPageData } from "$lib/pv/types";

  export let data: ValidationPageData;

  const SCENARIOS = scenarios(data.synthetic);
  let scenario: ScenarioId = "recorded";
  let t: Thresholds = { ...data.defaults };
  let shown: Record<Severity, boolean> = { critical: true, high: true, medium: true, low: true };
  let selected = data.series.find((s) => !s.error)?.id ?? "";

  $: current = SCENARIOS.find((s) => s.id === scenario)!;
  $: series = applyScenario(data.series, data.synthetic, scenario);
  $: problems = thresholdProblems(t);
  $: exceptions = problems.length ? [] : markScenario(runChecks(series, t, data.holidays), series, data.synthetic, scenario);
  $: counts = countBySeverity(exceptions);
  $: visible = exceptions.filter((e) => shown[e.severity]);
  $: chartSeries = series.find((s) => s.id === selected);
  $: labelOf = new Map(series.map((s) => [s.id, s.label]));
  $: unavailable = data.series.filter((s) => s.error).map((s) => `${s.id}: ${s.error}`);

  function reset(): void {
    t = { ...data.defaults };
  }
  function pick(id: string): void {
    if (labelOf.has(id)) selected = id;
    else selected = series.find((s) => s.source === id)?.id ?? selected;
  }
</script>

<svelte:head>
  <title>Price validation · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="pv-title">
  <h2 id="pv-title" class="section-title">Price validation</h2>
  <p>
    Data-quality checks on daily prices from FinTekkers: four Treasuries priced from FedInvest, SPY,
    BTCUSD and EUR/USD, 1 Jun to 5 Dec 2026. Each rule looks for something a loader can get wrong without
    failing: a price that stops moving, days with nothing stored, zeros, jumps, crossed quotes, double
    loads, and a whole source missing on one day.
  </p>

  <div class="group" role="group" aria-label="Scenario">
    {#each SCENARIOS as s}
      <button type="button" class="toggle" class:synthetic={s.synthetic} aria-pressed={s.id === scenario} on:click={() => (scenario = s.id)}
        >{s.label}</button
      >
    {/each}
  </div>
  <p class="status" class:warn={current.synthetic} data-testid="scenario-note">{current.description}</p>

  <fieldset class="thresholds">
    <legend>Thresholds</legend>
    <label>Stale after <input type="number" min="1" step="1" bind:value={t.staleDays} /> unchanged days</label>
    <label>Spike above <input type="number" min="0.5" step="0.5" bind:value={t.spikeK} /> σ</label>
    <label>σ window <input type="number" min="2" step="1" bind:value={t.spikeWindow} /> returns</label>
    <label>Outage when more than <input type="number" min="0" max="0.99" step="0.05" bind:value={t.outageShare} /> of a source</label>
    <label>As of <input class="date" type="date" bind:value={t.asOf} /></label>
    <button type="button" class="toggle solo" on:click={reset}>Reset</button>
  </fieldset>
  {#each problems as p}<p class="status warn">Check the thresholds: {p}.</p>{/each}

  <p class="summary" data-testid="pv-summary">
    {exceptions.length} exceptions:
    {#each SEVERITY_ORDER as sev, i}{i ? " · " : ""}{counts[sev]} {sev}{/each}
  </p>
  {#each unavailable as u}<p class="status">Unavailable: {u}</p>{/each}
</article>

<section class="card block" aria-labelledby="ex-title">
  <h3 id="ex-title" class="panel-title">Exceptions by severity</h3>
  <div class="group" role="group" aria-label="Show severities">
    {#each SEVERITY_ORDER as sev}
      <button type="button" class="toggle" aria-pressed={shown[sev]} on:click={() => (shown = { ...shown, [sev]: !shown[sev] })}
        ><span class="dot" style="background: {SEVERITY_STYLE[sev].color}" />{sev} ({counts[sev]})</button
      >
    {/each}
  </div>
  <div class="table-wrap">
    <table data-testid="exceptions-table">
      <thead>
        <tr>
          <th>Severity</th>
          <th>Rule</th>
          <th>Series / source</th>
          <th>Date</th>
          <th>Detail</th>
        </tr>
      </thead>
      <tbody>
        {#each visible as e}
          <tr class:synthetic={e.synthetic}>
            <td><span class="sev" style="color: {SEVERITY_STYLE[e.severity].color}">{e.severity}</span></td>
            <td>{RULE_LABELS[e.rule]}</td>
            <td><button type="button" class="link" on:click={() => pick(e.seriesId)}>{e.seriesId}</button></td>
            <td>{e.from ? `${dateLabel(e.from)} – ` : ""}{dateLabel(e.date)}</td>
            <td class="detail">{#if e.synthetic}<strong class="tag">SYNTHETIC</strong> {/if}{e.message}</td>
          </tr>
        {:else}
          <tr><td colspan="5">No exceptions shown.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<section class="card block" aria-labelledby="chart-title">
  <h3 id="chart-title" class="panel-title">Series</h3>
  <div class="group" role="group" aria-label="Series">
    {#each series as s (s.id)}
      <button type="button" class="toggle" aria-pressed={s.id === selected} disabled={!!s.error} on:click={() => (selected = s.id)}>{s.id}</button>
    {/each}
  </div>
  {#if chartSeries && !chartSeries.error}
    {@const obs = chartSeries.observations}
    {@const mine = exceptions.filter((e) => e.seriesId === chartSeries?.id || e.seriesId === chartSeries?.source)}
    <p class="status" data-testid="series-note">
      {chartSeries.label} · source {chartSeries.source} · {chartSeries.calendar} calendar · {obs.length} rows,
      {dateLabel(obs[0]?.date)} to {dateLabel(obs[obs.length - 1]?.date)} · last price {value(obs[obs.length - 1]?.price)}
      · {mine.length} exceptions
    </p>
    <PlotlyChart
      spec={seriesSpec(chartSeries, exceptions)}
      label="{chartSeries.label}: daily price{obs.some((o) => o.bid !== null) ? ', bid and ask' : ''}, with {mine.length} flagged points and shaded missing days"
      testid="series-chart"
      height={360}
    />
    <div class="note">
      <p>
        Markers: × critical, ◆ high, ▲ medium, ○ low. Shaded bands are missing days and source outages.
        FedInvest's bid and ask (stored since 27 Nov) are mid-day quotes, so the end-of-day price often sits
        outside them; that is not flagged.
      </p>
    </div>
  {/if}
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
  .thresholds {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 18px;
    margin: 0;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: 8px;
    font-size: 14px;
    color: var(--muted);
  }
  .thresholds legend {
    padding: 0 4px;
    font-weight: 600;
  }
  input {
    width: 7ch;
    padding: 5px 8px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    text-align: right;
  }
  input.date {
    width: auto;
    text-align: left;
  }
  .group {
    display: inline-flex;
    flex-wrap: wrap;
    align-self: flex-start;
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
  .toggle:disabled {
    color: var(--muted);
    cursor: not-allowed;
  }
  .toggle.solo {
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  .toggle.synthetic {
    font-style: italic;
  }
  .toggle[aria-pressed="true"] {
    background: #ffffff;
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .toggle:focus-visible,
  .link:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .dot {
    display: inline-block;
    width: 9px;
    height: 9px;
    margin-right: 6px;
    border-radius: 50%;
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
  .status.warn {
    color: #8a4b00;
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
    max-height: 560px;
    overflow-y: auto;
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
    vertical-align: top;
  }
  th {
    position: sticky;
    top: 0;
    background: #ffffff;
    font-family: var(--sans);
    font-weight: 600;
    color: var(--muted);
  }
  td.detail {
    white-space: normal;
    min-width: 32ch;
  }
  tr.synthetic td {
    background: #fff8eb;
  }
  .sev {
    font-weight: 600;
  }
  .tag {
    font-size: 12px;
    color: #8a4b00;
  }
  .link {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: var(--accent);
    text-decoration: underline;
    cursor: pointer;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
