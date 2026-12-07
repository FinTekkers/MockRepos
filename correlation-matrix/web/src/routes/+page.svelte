<!-- Correlation starter: a Pearson correlation matrix of daily log returns
     over a chosen window, drawn as a heatmap, and the rolling 60-day
     correlation of any two series. The server load (+page.server.ts) brings
     the recorded closes; every number here comes from
     $lib/corr/correlation.ts, recomputed in the browser when a control
     changes. Styling follows the other MockRepos pages (ft-theme tokens,
     cards, mono toggles). -->
<script lang="ts">
  import PlotlyChart from "../components/PlotlyChart.svelte";
  import { ROLLING_WINDOW, WINDOWS, correlationMatrix, rankedPairs, rollingCorrelation } from "$lib/corr/correlation";
  import { heatmapSpec, rollingSpec } from "$lib/corr/charts";
  import { corr, dateLabel } from "$lib/corr/format";
  import type { CorrPageData } from "$lib/corr/types";

  export let data: CorrPageData;

  const loaded = data.series.filter((s) => s.closes.length);
  const all = loaded.map((s) => s.ticker);
  const firstDate = Object.fromEntries(loaded.map((s) => [s.ticker, s.closes[0].date]));

  let selected: string[] = [...all];
  let windowDays = 252;
  let a = all[0] ?? "";
  let b = all.includes("BTCUSD") ? "BTCUSD" : all[1] ?? "";

  function toggle(t: string): void {
    selected = selected.includes(t) ? selected.filter((x) => x !== t) : all.filter((x) => x === t || selected.includes(x));
  }

  $: matrix = correlationMatrix(data.series, selected, windowDays);
  $: short = windowDays === 0 || matrix.n < windowDays;
  // The series that start last are the ones that cut the window short.
  $: latestStart = selected.map((t) => firstDate[t] ?? "").sort()[selected.length - 1];
  $: limiting = selected.filter((t) => firstDate[t] === latestStart);
  $: pairs = rankedPairs(matrix).filter((p) => Number.isFinite(p.r));
  $: closesOf = (t: string) => data.series.find((s) => s.ticker === t)?.closes ?? [];
  $: rolling = a && b && a !== b ? rollingCorrelation(closesOf(a), closesOf(b)) : null;
  $: fullPair = a && b && a !== b ? correlationMatrix(data.series, [a, b], 0) : null;
  $: lastRolling = rolling ? rolling.values[rolling.values.length - 1] : undefined;
  $: unavailable = data.series.filter((s) => s.error).map((s) => `${s.ticker}: ${s.error}`);
</script>

<svelte:head>
  <title>Correlation matrix · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="corr-title">
  <h2 id="corr-title" class="section-title">Correlation matrix</h2>
  <p>
    Pearson correlation of daily log returns from FinTekkers' recorded closes, on the dates every
    chosen series traded. Pick the series and the window for the matrix, and any two series for
    their rolling {ROLLING_WINDOW}-day correlation.
  </p>

  <div class="controls">
    <div class="group" role="group" aria-label="Series">
      {#each all as t}
        <button type="button" class="toggle" aria-pressed={selected.includes(t)} on:click={() => toggle(t)}>{t}</button>
      {/each}
    </div>
    <div class="group" role="group" aria-label="Window">
      {#each WINDOWS as w}
        <button type="button" class="toggle" aria-pressed={w.days === windowDays} on:click={() => (windowDays = w.days)}
          >{w.label}</button
        >
      {/each}
    </div>
  </div>

  {#if selected.length < 2}
    <p class="status">Pick at least two series.</p>
  {:else if matrix.n < 2}
    <p class="status">Too few common dates for these series.</p>
  {:else}
    <p class="summary" data-testid="corr-summary">
      {matrix.n} daily returns, {dateLabel(matrix.from)} to {dateLabel(matrix.to)}
      {#if pairs.length}
        · highest {pairs[0].a}/{pairs[0].b} {corr(pairs[0].r)} · lowest {pairs[pairs.length - 1].a}/{pairs[pairs.length - 1].b}
        {corr(pairs[pairs.length - 1].r)}
      {/if}
    </p>
    {#if short && windowDays !== 0}
      <p class="status">
        Only {matrix.n} common returns: {limiting.join(", ")} start{limiting.length === 1 ? "s" : ""} on
        {dateLabel(firstDate[limiting[0]])}.
      </p>
    {/if}
  {/if}
  {#each unavailable as u}<p class="status">Unavailable: {u}</p>{/each}
</article>

{#if selected.length >= 2 && matrix.n >= 2}
  <section class="card block" aria-labelledby="heat-title">
    <h3 id="heat-title" class="panel-title">Correlation heatmap</h3>
    <PlotlyChart
      spec={heatmapSpec(matrix)}
      label="Correlation matrix of {matrix.tickers.join(', ')} over {matrix.n} daily returns"
      testid="corr-heatmap"
      height={Math.max(280, 64 * matrix.tickers.length + 60)}
    />
    <div class="table-wrap">
      <table data-testid="corr-table">
        <thead>
          <tr>
            <th></th>
            {#each matrix.tickers as t}<th class="num">{t}</th>{/each}
          </tr>
        </thead>
        <tbody>
          {#each matrix.tickers as t, i}
            <tr>
              <th scope="row">{t}</th>
              {#each matrix.matrix[i] as r}<td class="num">{corr(r)}</td>{/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        +1: the two move together every day; 0: no linear relation; −1: opposite moves. Each pair uses the
        same {matrix.n} dates, so adding a shorter series shortens the window for every pair.
      </p>
    </div>
  </section>
{/if}

<section class="card block" aria-labelledby="roll-title">
  <h3 id="roll-title" class="panel-title">Rolling {ROLLING_WINDOW}-day correlation</h3>
  <div class="controls">
    <label class="field">
      <span>Series A</span>
      <select bind:value={a} data-testid="pair-a">
        {#each all as t}<option value={t}>{t}</option>{/each}
      </select>
    </label>
    <label class="field">
      <span>Series B</span>
      <select bind:value={b} data-testid="pair-b">
        {#each all as t}<option value={t}>{t}</option>{/each}
      </select>
    </label>
  </div>
  {#if !rolling}
    <p class="status">Pick two different series.</p>
  {:else if !rolling.values.length}
    <p class="status">Fewer than {ROLLING_WINDOW} common returns for {a} and {b}.</p>
  {:else}
    <p class="status" data-testid="rolling-summary">
      {a}/{b}: latest {corr(lastRolling)} ({dateLabel(rolling.dates[rolling.dates.length - 1])}) · whole history
      {corr(fullPair?.matrix[0][1])} over {fullPair?.n} returns (dashed) · {rolling.values.length} windows from
      {dateLabel(rolling.dates[0])}
    </p>
    <PlotlyChart
      spec={rollingSpec(rolling, `${a}/${b}`, fullPair?.matrix[0][1])}
      label="Rolling {ROLLING_WINDOW}-day correlation of {a} and {b} daily log returns"
      testid="rolling-chart"
    />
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
  select {
    padding: 7px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
  }
  .group {
    display: inline-flex;
    flex-wrap: wrap;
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
