<!-- Realized-vol starter: rolling close-to-close volatility (20/60/120
     days) with an EWMA overlay, and a volatility cone, for one ticker at a
     time. The server load (+page.server.ts) brings the recorded closes;
     every number here comes from computeVol ($lib/vol/vol.ts), recomputed
     in the browser when the ticker changes. Styling follows the other
     MockRepos pages (ft-theme tokens, cards, mono toggles; from
     var-calculator). -->
<script lang="ts">
  import PlotlyChart from "../components/PlotlyChart.svelte";
  import { LAMBDA, computeVol } from "$lib/vol/vol";
  import { coneSpec, rollingSpec } from "$lib/vol/charts";
  import { dateLabel, pct } from "$lib/vol/format";
  import type { VolPageData } from "$lib/vol/types";

  export let data: VolPageData;

  let ticker = data.series[0]?.ticker ?? "SPY";
  $: history = data.series.find((s) => s.ticker === ticker);
  $: result = history
    ? history.error
      ? ({ ok: false, error: `${ticker}: ${history.error}` } as const)
      : computeVol(ticker, history.closes, history.periodsPerYear)
    : ({ ok: false, error: `${ticker}: not loaded` } as const);
  $: unavailable = data.series.filter((s) => s.error).map((s) => `${s.ticker}: ${s.error}`);
  const last = <T,>(xs: T[]) => xs[xs.length - 1];
</script>

<svelte:head>
  <title>Realized volatility · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="rv-title">
  <h2 id="rv-title" class="section-title">Realized volatility</h2>
  <p>
    How much a price has actually moved, from FinTekkers' recorded daily closes: rolling
    close-to-close volatility over 20, 60 and 120 days, an exponentially weighted (EWMA, λ = {LAMBDA})
    estimate that reacts faster, and a volatility cone showing where today's level sits in each
    window's own history. Annualised with 252 trading days, or 365 for BTCUSD, which trades every day.
  </p>

  <div class="controls">
    <div class="group" role="group" aria-label="Ticker">
      {#each data.series as s}
        <button type="button" class="toggle" aria-pressed={s.ticker === ticker} on:click={() => (ticker = s.ticker)}
          >{s.ticker}</button
        >
      {/each}
    </div>
  </div>

  {#if result.ok}
    {@const v = result.view}
    <p class="summary" data-testid="vol-summary">
      {v.ticker} as of {dateLabel(v.asOf)}: {v.rolling
        .map((r) => `${r.window}d ${pct(last(r.series).value)}`)
        .join(" · ")} · EWMA {pct(last(v.ewma).value)}
    </p>
    <p class="status">
      {v.returns} daily log returns, {dateLabel(v.firstDate)} to {dateLabel(v.asOf)}, ×√{v.periodsPerYear}.
      Full-sample volatility {pct(v.fullSample)}.
    </p>
  {:else}
    <p class="status">{result.error}</p>
  {/if}
  {#each unavailable as u}<p class="status">Unavailable: {u}</p>{/each}
</article>

{#if result.ok}
  {@const v = result.view}
  <section class="card block" aria-labelledby="rolling-title">
    <h3 id="rolling-title" class="panel-title">Rolling volatility and EWMA</h3>
    <PlotlyChart
      spec={rollingSpec(v.rolling, v.ewma, LAMBDA)}
      label="{v.ticker} annualised rolling 20, 60 and 120-day volatility with the EWMA estimate, {dateLabel(v.firstDate)} to {dateLabel(v.asOf)}"
      testid="rolling-chart"
      height={360}
    />
    <div class="note">
      <p>
        Each point is the sample standard deviation of the last N daily log returns up to that day.
        EWMA: v<sub>t</sub> = λ·v<sub>t−1</sub> + (1 − λ)·r<sub>t</sub>², zero mean, seeded with the
        mean of r² over the first 20 returns.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="cone-title">
    <h3 id="cone-title" class="panel-title">Volatility cone</h3>
    <PlotlyChart
      spec={coneSpec(v.cone)}
      label="{v.ticker} volatility cone: minimum, quartiles, median, maximum and latest rolling volatility by window length"
      testid="cone-chart"
    />
    <div class="table-wrap">
      <table data-testid="cone-table">
        <thead>
          <tr>
            <th>Window</th>
            <th class="num">Windows</th>
            <th class="num">Min</th>
            <th class="num">25th</th>
            <th class="num">Median</th>
            <th class="num">75th</th>
            <th class="num">Max</th>
            <th class="num">Latest</th>
          </tr>
        </thead>
        <tbody>
          {#each v.cone as c (c.window)}
            <tr>
              <td>{c.window} days</td>
              <td class="num">{c.count}</td>
              <td class="num">{pct(c.min)}</td>
              <td class="num">{pct(c.q25)}</td>
              <td class="num">{pct(c.median)}</td>
              <td class="num">{pct(c.q75)}</td>
              <td class="num">{pct(c.max)}</td>
              <td class="num">{pct(c.latest)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        For each window length, the distribution of every overlapping rolling volatility in the
        recorded history (quartiles by linear interpolation). Overlapping windows are not
        independent, so the cone is descriptive, not a confidence interval.
      </p>
    </div>
  </section>
{/if}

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
