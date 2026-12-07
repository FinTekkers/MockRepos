<!-- Portfolio performance starter: a synthetic portfolio of FinTekkers
     tickers valued every day on the recorded closes, with time-weighted and
     money-weighted returns over MTD, QTD, YTD and since inception against
     SPY. The server load (+page.server.ts) brings the portfolio and closes;
     every number here comes from $lib/perf/performance.ts, recomputed in the
     browser when the as-of date changes. Styling follows the other
     MockRepos pages (ft-theme tokens, cards, mono tables). -->
<script lang="ts">
  import GrowthChart from "$lib/perf/GrowthChart.svelte";
  import { dailyValues, growth, periodTable, summary, type DailyValue } from "$lib/perf/performance";
  import { dateLabel, money, pct, qty } from "$lib/perf/format";
  import type { PerfPageData } from "$lib/perf/types";

  export let data: PerfPageData;

  const p = data.portfolio;
  const bench = data.closes[p.benchmark] ?? [];
  let values: DailyValue[] = [];
  let error = "";
  try {
    if (!data.errors.length) values = dailyValues(p, data.closes);
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  let asOf = values.length ? values[values.length - 1].date : "";
  $: idx = values.findIndex((v) => v.date === asOf);
  $: rows = idx >= 0 ? periodTable(values, bench, idx) : [];
  $: points = idx >= 0 ? growth(values.slice(0, idx + 1), bench) : [];
  $: totals = idx >= 0 ? summary(values, p.flows, idx) : undefined;
  $: day = values[idx];
  $: si = rows.find((r) => r.period === "SI");
  $: holdings = day
    ? p.tickers
        .filter((t) => day.holdings[t] !== 0)
        .map((t) => ({ ticker: t, shares: day.holdings[t], close: day.prices[t], value: day.holdings[t] * day.prices[t] }))
    : [];
  const LABEL = { MTD: "Month to date", QTD: "Quarter to date", YTD: "Year to date", SI: "Since inception" };
</script>

<svelte:head>
  <title>Portfolio performance · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="perf-title">
  <h2 id="perf-title" class="section-title">Portfolio performance</h2>
  <p>
    A <strong>synthetic</strong> portfolio of {p.tickers.join(", ")} with made-up deposits and
    withdrawals, valued every day on FinTekkers' recorded closes. Time-weighted return
    (daily linking) measures the holdings; money-weighted return (XIRR) also counts when
    the money came and went. Benchmark: {p.benchmark}.
  </p>

  {#if values.length}
    <div class="controls">
      <label class="field">
        <span>As of</span>
        <select bind:value={asOf} data-testid="as-of">
          {#each [...values].reverse() as v (v.date)}<option value={v.date}>{v.date}</option>{/each}
        </select>
      </label>
    </div>
  {/if}

  {#if totals && si}
    <p class="summary" data-testid="perf-summary">
      {money(totals.marketValue)} on {dateLabel(totals.date)} · TWR {pct(si.twr)} vs {p.benchmark}
      {pct(si.benchmark)} · MWR {pct(si.mwr)} since {dateLabel(p.inception)}
    </p>
    <p class="status">
      Net contributions {money(totals.netContributions)} · gain {money(totals.gain)} · cash {money(totals.cash)}
    </p>
  {/if}
  {#if error}<p class="status">Cannot value the portfolio: {error}</p>{/if}
  {#each data.errors as e}<p class="status">Unavailable: {e}</p>{/each}
</article>

{#if points.length}
  <section class="card block" aria-labelledby="growth-title">
    <h3 id="growth-title" class="panel-title">Growth of $10,000 since {dateLabel(p.inception)}</h3>
    <GrowthChart {points} benchmark={p.benchmark} flowDates={p.flows.map((f) => f.date)} />
  </section>

  <section class="card block" aria-labelledby="returns-title">
    <h3 id="returns-title" class="panel-title">Returns to {dateLabel(asOf)}</h3>
    <div class="table-wrap">
      <table data-testid="returns-table">
        <thead>
          <tr>
            <th>Period</th>
            <th>From close of</th>
            <th class="num">TWR</th>
            <th class="num">{p.benchmark}</th>
            <th class="num">Excess</th>
            <th class="num">MWR</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.period)}
            <tr>
              <td>{LABEL[r.period]}{r.fromInception && r.period !== "SI" ? "*" : ""}</td>
              <td>{dateLabel(r.from)}</td>
              <td class="num">{pct(r.twr)}</td>
              <td class="num">{pct(r.benchmark)}</td>
              <td class="num">{pct(r.excess)}</td>
              <td class="num">{pct(r.mwr)}</td>
            </tr>
            {#if r.annualized}
              <tr class="sub">
                <td>&nbsp;&nbsp;annualized</td>
                <td>{r.days} days</td>
                <td class="num">{pct(r.annualized.twr)}</td>
                <td class="num">{pct(r.annualized.benchmark)}</td>
                <td class="num">{pct(r.annualized.twr - r.annualized.benchmark)}</td>
                <td class="num">{pct(r.annualized.mwr)}</td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Returns run from the close of the last trading day before the period. Flows and trades
        happen at the close; a day's return is (value − flow) ÷ previous value − 1. MWR is the
        XIRR of the starting value, the flows and the ending value, shown over the period (not
        annualized unless marked). Excess is TWR minus {p.benchmark}.
        {#if rows.some((r) => r.fromInception && r.period !== "SI")}* The portfolio started inside
          this period, so it runs from inception.{/if}
      </p>
    </div>
  </section>

  <div class="two">
    <section class="card block" aria-labelledby="holdings-title">
      <h3 id="holdings-title" class="panel-title">Holdings on {dateLabel(asOf)}</h3>
      <div class="table-wrap">
        <table data-testid="holdings-table">
          <thead>
            <tr><th>Ticker</th><th class="num">Shares</th><th class="num">Close</th><th class="num">Value</th><th class="num">Weight</th></tr>
          </thead>
          <tbody>
            {#each holdings as h (h.ticker)}
              <tr>
                <td>{h.ticker}</td>
                <td class="num">{qty(h.shares)}</td>
                <td class="num">{money(h.close)}</td>
                <td class="num">{money(h.value)}</td>
                <td class="num">{pct(h.value / day.marketValue, 1).replace("+", "")}</td>
              </tr>
            {/each}
            <tr>
              <td>Cash</td><td></td><td></td>
              <td class="num">{money(day.cash)}</td>
              <td class="num">{pct(day.cash / day.marketValue, 1).replace("+", "")}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="card block" aria-labelledby="flows-title">
      <h3 id="flows-title" class="panel-title">External cash flows (synthetic)</h3>
      <div class="table-wrap">
        <table data-testid="flows-table">
          <thead><tr><th>Date</th><th>Flow</th><th class="num">Amount</th></tr></thead>
          <tbody>
            {#each p.flows as f}
              <tr class:future={f.date > asOf}>
                <td>{f.date}</td>
                <td>{f.note ?? (f.amount > 0 ? "deposit" : "withdrawal")}</td>
                <td class="num">{money(f.amount)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  </div>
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
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
    font-weight: 500;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .narrative .status {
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
  .two {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 24px;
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
  tr.sub td,
  tr.future td {
    color: var(--muted);
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
