<!-- Portfolio-optimizer starter: annualised means and covariance from a
     chosen window of recorded daily closes, then long-only mean-variance
     portfolios with a weight cap: minimum variance, maximum Sharpe (SOFR as
     the risk-free rate) and the efficient frontier. The server load
     (+page.server.ts) brings the closes and the SOFR fixing; every number
     here comes from $lib/opt/optimizer.ts, recomputed in the browser when a
     control changes. Styling follows the other MockRepos pages (ft-theme
     tokens, cards, mono toggles); copied from correlation-matrix's page. -->
<script lang="ts">
  import PlotlyChart from "../components/PlotlyChart.svelte";
  import { WINDOWS, estimate, frontier, maxSharpe, minVariance, sofrToAnnual, type Portfolio } from "$lib/opt/optimizer";
  import { frontierSpec } from "$lib/opt/charts";
  import { dateLabel, pct, ratio } from "$lib/opt/format";
  import type { OptPageData } from "$lib/opt/types";

  export let data: OptPageData;

  const CAPS = [1, 0.5, 0.4, 0.3, 0.25];
  const POINTS = 30;

  const loaded = data.series.filter((s) => s.closes.length);
  const all = loaded.map((s) => s.ticker);
  const firstDate = Object.fromEntries(loaded.map((s) => [s.ticker, s.closes[0].date]));
  const rf = data.riskFree.sofrPercent !== null ? sofrToAnnual(data.riskFree.sofrPercent) : 0;

  let selected: string[] = [...all];
  let windowDays = 252;
  let cap = 1;
  let pick: "minvar" | "sharpe" | "frontier" = "sharpe";
  let point = Math.floor(POINTS / 2);

  function toggle(t: string): void {
    selected = selected.includes(t) ? selected.filter((x) => x !== t) : all.filter((x) => x === t || selected.includes(x));
  }

  $: est = estimate(data.series, selected, windowDays);
  $: feasible = selected.length >= 2 && est.n >= 2 && cap * selected.length >= 1 - 1e-12;
  $: mv = feasible ? minVariance(est.mu, est.cov, cap, rf) : null;
  $: ms = feasible ? maxSharpe(est.mu, est.cov, rf, cap) : null;
  $: front = feasible ? frontier(est.mu, est.cov, cap, rf, POINTS) : [];
  $: onFrontier = front[Math.min(point, front.length - 1)];
  $: chosen = (pick === "minvar" ? mv : pick === "sharpe" ? ms ?? mv : onFrontier ?? mv) as Portfolio | null;
  $: assets = est.tickers.map((ticker, i) => ({
    ticker,
    ret: est.mu[i],
    vol: Math.sqrt(est.cov[i][i]),
  }));
  $: latestStart = selected.map((t) => firstDate[t] ?? "").sort()[selected.length - 1];
  $: limiting = selected.filter((t) => firstDate[t] === latestStart);
  $: unavailable = [
    ...data.series.filter((s) => s.error).map((s) => `${s.ticker}: ${s.error}`),
    ...(data.riskFree.error ? [`SOFR: ${data.riskFree.error} (risk-free rate set to 0)`] : []),
  ];
</script>

<svelte:head>
  <title>Portfolio optimizer · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="opt-title">
  <h2 id="opt-title" class="section-title">Portfolio optimizer</h2>
  <p>
    Long-only mean-variance portfolios from FinTekkers' recorded daily closes: annualised mean returns and
    covariance over the chosen window, then the minimum-variance portfolio, the maximum-Sharpe portfolio and
    the efficient frontier between them, with every weight capped. Means from a year of history are noisy
    estimates, not forecasts.
  </p>

  <div class="controls">
    <div class="group" role="group" aria-label="Assets">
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
    <div class="group" role="group" aria-label="Weight cap">
      {#each CAPS as c}
        <button type="button" class="toggle" aria-pressed={c === cap} on:click={() => (cap = c)}
          >≤{Math.round(c * 100)}%</button
        >
      {/each}
    </div>
  </div>

  {#if selected.length < 2}
    <p class="status">Pick at least two assets.</p>
  {:else if est.n < 2}
    <p class="status">Too few common dates for these assets.</p>
  {:else}
    <p class="summary" data-testid="opt-summary">
      {est.n} daily returns, {dateLabel(est.from)} to {dateLabel(est.to)} · risk-free {pct(rf, 2)}
    </p>
    <p class="status">
      Risk-free: SOFR {data.riskFree.sofrPercent ?? "—"}% on {dateLabel(data.riskFree.date)} (ACT/360), × 365/360.
      {#if windowDays === 0 || est.n < windowDays}
        {#if windowDays !== 0}Only {est.n} common returns: {limiting.join(", ")} start{limiting.length === 1 ? "s" : ""} on
          {dateLabel(firstDate[limiting[0]])}.{/if}
      {/if}
    </p>
    {#if !feasible}
      <p class="status">A ≤{Math.round(cap * 100)}% cap on {selected.length} assets cannot add up to 100%: raise the cap or add assets.</p>
    {/if}
  {/if}
  {#each unavailable as u}<p class="status">Unavailable: {u}</p>{/each}
</article>

{#if feasible && mv && chosen}
  <section class="card block" aria-labelledby="front-title">
    <h3 id="front-title" class="panel-title">Efficient frontier</h3>
    <div class="controls">
      <div class="group" role="group" aria-label="Selected portfolio">
        <button type="button" class="toggle" aria-pressed={pick === "minvar"} on:click={() => (pick = "minvar")}>Min variance</button>
        <button type="button" class="toggle" aria-pressed={pick === "sharpe"} on:click={() => (pick = "sharpe")} disabled={!ms}
          >Max Sharpe</button
        >
        <button type="button" class="toggle" aria-pressed={pick === "frontier"} on:click={() => (pick = "frontier")}
          >On frontier</button
        >
      </div>
      {#if pick === "frontier"}
        <label class="field">
          <span>Target return {pct(onFrontier?.ret, 1)}</span>
          <input type="range" min="0" max={front.length - 1} step="1" bind:value={point} data-testid="frontier-point" />
        </label>
      {/if}
    </div>
    {#if !ms}
      <p class="status">No asset's mean return beats the risk-free rate here, so there is no maximum-Sharpe portfolio.</p>
    {/if}
    <PlotlyChart
      spec={frontierSpec({ frontier: front, assets, minVar: mv, maxSharpe: ms, selected: chosen, rf })}
      label="Efficient frontier of {est.tickers.join(', ')} with each asset, the minimum-variance and maximum-Sharpe portfolios"
      testid="frontier-chart"
      height={420}
    />
    <div class="note">
      <p>
        Each point on the line is the lowest-volatility portfolio for its return, long-only with every weight at most
        {Math.round(cap * 100)}%. The dashed line runs from the risk-free rate through the maximum-Sharpe portfolio.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="weights-title">
    <h3 id="weights-title" class="panel-title">
      {pick === "minvar" ? "Minimum-variance" : pick === "sharpe" && ms ? "Maximum-Sharpe" : "Frontier"} portfolio
    </h3>
    <p class="status" data-testid="portfolio-summary">
      Return {pct(chosen.ret, 2)} · volatility {pct(chosen.vol, 2)} · Sharpe {ratio(chosen.sharpe)}
    </p>
    <div class="table-wrap">
      <table data-testid="weights-table">
        <thead>
          <tr>
            <th>Asset</th>
            <th class="num">Weight</th>
            <th class="num">Mean return</th>
            <th class="num">Volatility</th>
            <th class="num">Sharpe</th>
          </tr>
        </thead>
        <tbody>
          {#each assets as a, i}
            <tr class:zero={chosen.w[i] < 5e-5}>
              <th scope="row">{a.ticker}</th>
              <td class="num">{pct(chosen.w[i], 1)}</td>
              <td class="num">{pct(a.ret, 1)}</td>
              <td class="num">{pct(a.vol, 1)}</td>
              <td class="num">{ratio((a.ret - rf) / a.vol)}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Portfolio</th>
            <td class="num">{pct(chosen.w.reduce((s, x) => s + x, 0), 1)}</td>
            <td class="num">{pct(chosen.ret, 1)}</td>
            <td class="num">{pct(chosen.vol, 1)}</td>
            <td class="num">{ratio(chosen.sharpe)}</td>
          </tr>
        </tfoot>
      </table>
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
  .field {
    display: inline-flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: var(--muted);
    font-family: var(--mono);
  }
  input[type="range"] {
    width: min(320px, 70vw);
    accent-color: var(--accent);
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
  .toggle:disabled {
    color: var(--muted);
    cursor: not-allowed;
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
  tfoot th,
  tfoot td {
    border-bottom: 0;
    border-top: 2px solid var(--line);
    font-weight: 600;
    color: var(--ink);
  }
  tr.zero td {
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
