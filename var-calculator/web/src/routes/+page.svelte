<!-- VaR starter: holdings, 1-day VaR / ES (historical and parametric) at 95%
     and 99%, 10-day scaling, a P&L histogram and a rolling backtest. The
     server load (+page.server.ts) brings the recorded closes and the
     illustrative portfolio; every number here comes from computeRisk
     ($lib/var/risk.ts), recomputed in the browser when a control changes.
     Styling follows the other MockRepos pages (ft-theme tokens, cards, mono
     toggles). -->
<script lang="ts">
  import PlotlyChart from "../components/PlotlyChart.svelte";
  import { computeRisk } from "$lib/var/risk";
  import { backtestSpec, histogramSpec } from "$lib/var/charts";
  import { dateLabel, money, pct } from "$lib/var/format";
  import type { Holding, VarPageData } from "$lib/var/types";

  export let data: VarPageData;

  const LOOKBACKS = [
    { label: "1Y", days: 250 },
    { label: "2Y", days: 500 },
    { label: "All", days: 0 },
  ];

  let holdings: Holding[] = data.portfolio.holdings.map((h) => ({ ...h }));
  let lookback = 0;

  $: result = computeRisk({ series: data.series, holdings, lookback });
  $: unavailable = data.series.filter((s) => s.error).map((s) => `${s.ticker}: ${s.error}`);

  function reset(): void {
    holdings = data.portfolio.holdings.map((h) => ({ ...h }));
  }
</script>

<svelte:head>
  <title>VaR calculator · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="var-title">
  <h2 id="var-title" class="section-title">Value at risk</h2>
  <p>
    One-day value at risk and expected shortfall for a small portfolio, from FinTekkers' recorded
    daily closes. Historical VaR replays each past day's returns on today's holdings; parametric
    VaR assumes normal returns with the sample covariance. The holdings are
    <strong>illustrative</strong>, not anyone's real book: edit the quantities to try your own.
  </p>

  <div class="controls">
    <div class="group" role="group" aria-label="Lookback">
      {#each LOOKBACKS as l}
        <button type="button" class="toggle" aria-pressed={l.days === lookback} on:click={() => (lookback = l.days)}
          >{l.label}</button
        >
      {/each}
    </div>
    <button type="button" class="toggle solo" on:click={reset}>Reset holdings</button>
  </div>

  {#if result.ok}
    <p class="summary" data-testid="var-summary">
      99% 1-day VaR {money(result.view.rows[1].historical.var)} (historical) on {money(result.view.total)}
      · {pct(result.view.rows[1].historical.var / result.view.total, 2)} of value
    </p>
    <p class="status">
      {result.view.pnl.length} daily P&amp;Ls, {dateLabel(result.view.firstDate)} to {dateLabel(result.view.asOf)},
      on dates every holding traded (BTCUSD's weekend moves fall into Monday).
    </p>
  {:else}
    <p class="status">{result.error}</p>
  {/if}
  {#each unavailable as u}<p class="status">Unavailable: {u}</p>{/each}
</article>

<section class="card block" aria-labelledby="holdings-title">
  <h3 id="holdings-title" class="panel-title">Holdings (illustrative)</h3>
  <div class="table-wrap">
    <table data-testid="holdings-table">
      <thead>
        <tr>
          <th>Ticker</th>
          <th class="num">Quantity</th>
          <th class="num">Close</th>
          <th class="num">Value</th>
          <th class="num">Weight</th>
        </tr>
      </thead>
      <tbody>
        {#each holdings as h, i (h.ticker)}
          {@const p = result.ok ? result.view.book.find((b) => b.ticker === h.ticker) : undefined}
          <tr>
            <td>{h.ticker}</td>
            <td class="num">
              <input
                type="number"
                step="any"
                aria-label="{h.ticker} quantity"
                bind:value={holdings[i].quantity}
              />
            </td>
            <td class="num">{money(p?.price, 2)}</td>
            <td class="num">{money(p?.value)}</td>
            <td class="num">{p ? pct(p.weight) : "—"}</td>
          </tr>
        {/each}
      </tbody>
      {#if result.ok}
        <tfoot>
          <tr>
            <td colspan="3">Total</td>
            <td class="num">{money(result.view.total)}</td>
            <td class="num">100.0%</td>
          </tr>
        </tfoot>
      {/if}
    </table>
  </div>
</section>

{#if result.ok}
  {@const v = result.view}
  <section class="card block" aria-labelledby="risk-title">
    <h3 id="risk-title" class="panel-title">VaR and expected shortfall</h3>
    <div class="table-wrap">
      <table data-testid="risk-table">
        <thead>
          <tr>
            <th>Measure</th>
            {#each v.rows as r}<th class="num">{Math.round(r.confidence * 100)}%</th>{/each}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Historical VaR, 1 day</td>
            {#each v.rows as r}<td class="num">{money(r.historical.var)}</td>{/each}
          </tr>
          <tr>
            <td>Historical ES, 1 day</td>
            {#each v.rows as r}<td class="num">{money(r.historical.es)}</td>{/each}
          </tr>
          <tr>
            <td>Parametric VaR, 1 day</td>
            {#each v.rows as r}<td class="num">{money(r.parametric.var)}</td>{/each}
          </tr>
          <tr>
            <td>Parametric ES, 1 day</td>
            {#each v.rows as r}<td class="num">{money(r.parametric.es)}</td>{/each}
          </tr>
          <tr class="scaled">
            <td>Historical VaR, {v.horizonDays} day (×√{v.horizonDays})</td>
            {#each v.rows as r}<td class="num">{money(r.scaled.historical)}</td>{/each}
          </tr>
          <tr class="scaled">
            <td>Parametric VaR, {v.horizonDays} day (×√{v.horizonDays})</td>
            {#each v.rows as r}<td class="num">{money(r.scaled.parametric)}</td>{/each}
          </tr>
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Losses are positive. Historical VaR is the k-th worst day of {v.pnl.length}
        (k = {v.rows.map((r) => r.historical.tail).join(" and ")}); ES is the average of those k days.
        Parametric uses μ = {money(v.rows[0].parametric.mu)} and σ = {money(v.rows[0].parametric.sigma)}
        a day: VaR = zσ − μ, with z = {v.rows.map((r) => r.parametric.z.toFixed(3)).join(" and ")}.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="hist-title">
    <h3 id="hist-title" class="panel-title">Daily P&amp;L on today's holdings</h3>
    <PlotlyChart
      spec={histogramSpec(v.pnl, v.rows)}
      label="Histogram of {v.pnl.length} daily portfolio P&L values with the 95% and 99% historical VaR marked"
      testid="pnl-histogram"
    />
  </section>

  <section class="card block" aria-labelledby="bt-title">
    <h3 id="bt-title" class="panel-title">Backtest: rolling {v.backtests[0].window}-day historical VaR</h3>
    <p class="status" data-testid="backtest-summary">
      {v.backtests
        .map((bt) => `${Math.round(bt.confidence * 100)}%: ${bt.exceptions.length} exceptions in ${bt.tested} days (expected ${bt.expected.toFixed(1)}).`)
        .join(" ")}
      {#if v.basel}
        Last {v.basel.days} days at 99%: {v.basel.exceptions}, Basel <strong>{v.basel.zone}</strong> zone.
      {/if}
    </p>
    <PlotlyChart
      spec={backtestSpec(v.backtests)}
      label="Daily portfolio P&L against the rolling 95% and 99% VaR, with 99% exceptions marked"
      testid="backtest-chart"
      height={360}
    />
    <div class="table-wrap">
      <table data-testid="exceptions-table">
        <thead>
          <tr>
            <th>99% exception</th>
            <th class="num">P&amp;L</th>
            <th class="num">VaR that day</th>
          </tr>
        </thead>
        <tbody>
          {#each v.backtests[1].exceptions as e (e.date)}
            <tr>
              <td>{dateLabel(e.date)}</td>
              <td class="num">{money(e.pnl)}</td>
              <td class="num">{money(e.var)}</td>
            </tr>
          {:else}
            <tr><td colspan="3">No exceptions.</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Each day's VaR uses only the {v.backtests[0].window} days before it, on today's holdings.
        The backtest always uses the full history, whatever the lookback above.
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
  input {
    width: 9ch;
    padding: 5px 8px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    text-align: right;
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
  .toggle.solo {
    border: 1px solid var(--line);
    border-radius: 8px;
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
  tfoot td {
    font-weight: 600;
  }
  .num {
    text-align: right;
  }
  tr.scaled td {
    color: var(--muted);
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
