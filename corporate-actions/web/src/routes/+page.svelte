<!-- Corporate-actions starter: a SYNTHETIC company's raw and adjusted
     prices, the backward adjustment factor of each action, and what a
     250-share holding receives. Every number comes from the server load
     (+page.server.ts → $lib/server/ca.ts → $lib/ca/actions.ts). Styling
     follows the other MockRepos pages (ft-theme tokens, cards, mono tables). -->
<script lang="ts">
  import PlotlyChart from "../components/PlotlyChart.svelte";
  import { priceSpec } from "$lib/ca/charts";
  import { dateLabel, factor, pct, usd } from "$lib/ca/format";
  import type { CaPageData } from "$lib/ca/types";

  export let data: CaPageData;
  const s = data.summary;
  const sec = data.security;
</script>

<svelte:head>
  <title>Corporate actions · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="ca-title">
  <h2 id="ca-title" class="section-title">Corporate actions</h2>
  <p>
    Dividends, splits, a reverse split, a special dividend and a spin-off, applied to a price series. Backward adjustment
    keeps the latest price as traded and scales every earlier price, so the adjusted series has no jump on an ex-date.
  </p>
  <p class="badge" data-testid="synthetic"><strong>Synthetic data.</strong> {sec.name} ({sec.ticker}), its actions and its prices are
    invented (scripts/generate.ts). Not market data.</p>
  <p class="summary" data-testid="ca-summary">
    {dateLabel(s.first)} → {dateLabel(s.last)} · raw {pct(s.priceReturn)} · adjusted {pct(s.adjustedReturn)} · total return {pct(s.totalReturn)}
  </p>
</article>

<section class="card block" aria-labelledby="chart-title">
  <h3 id="chart-title" class="panel-title">Raw vs adjusted close</h3>
  <PlotlyChart
    spec={priceSpec(data.bars, data.totalReturn, data.actions)}
    label="{sec.ticker} raw close, adjusted close and total-return index, {dateLabel(s.first)} to {dateLabel(s.last)}, with ex-dates marked"
    testid="price-chart"
    height={380}
  />
  <div class="note">
    <p>
      The raw close drops on every ex-date (by the split ratio or the amount paid out); the adjusted close does not. The
      total-return index reinvests each payout at the ex-date close and is rebased to the first adjusted close, so it
      ends close to the adjusted line: the two differ only in how a dividend compounds on its ex-date.
    </p>
  </div>
</section>

<section class="card block" aria-labelledby="f-title">
  <h3 id="f-title" class="panel-title">Adjustment factors</h3>
  <div class="table-wrap">
    <table data-testid="factors">
      <thead>
        <tr>
          <th>Ex-date</th><th>Action</th><th class="num">Prev close</th><th class="num">Price factor</th>
          <th class="num">Volume factor</th><th class="num">Cumulative</th><th class="num">Cum. volume</th>
        </tr>
      </thead>
      <tbody>
        {#each data.factors as r}
          <tr>
            <td>{r.exDate}</td>
            <td class="name">{r.description}</td>
            <td class="num">{r.prevClose.toFixed(2)}</td>
            <td class="num">{factor(r.priceFactor)}</td>
            <td class="num">{factor(r.volumeFactor)}</td>
            <td class="num">{factor(r.cumulative)}</td>
            <td class="num">{factor(r.cumulativeVolume)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <div class="note">
    <p>
      Split r-for-1: price × 1/r, volume × r. Dividend D: price × (1 − D / previous close). Spin-off of k shares worth S:
      price × (1 − k·S / previous close). "Cumulative" multiplies this and every later factor: it is what a price on the
      day before this ex-date is multiplied by. Prices before {dateLabel(data.factors[0]?.exDate)} are × {factor(data.factors[0]?.cumulative ?? 1)}.
    </p>
  </div>
</section>

<section class="card block" aria-labelledby="h-title">
  <h3 id="h-title" class="panel-title">Entitlements: {data.holding.shares} shares bought {dateLabel(data.holding.from)}</h3>
  <p class="status" data-testid="holding-summary">
    Now {s.finalShares} {sec.ticker} + {s.spinShares} spin-off shares · cash received {usd(s.cashReceived)}
  </p>
  <div class="table-wrap">
    <table data-testid="entitlements">
      <thead>
        <tr><th>Date</th><th></th><th>What happens</th><th class="num">Shares</th><th class="num">Cash</th><th class="num">New shares</th></tr>
      </thead>
      <tbody>
        {#each data.entitlements as e}
          <tr class:pay={e.event === "pay"}>
            <td>{e.date}</td>
            <td><span class="tag">{e.event === "ex" ? "ex-date" : "pay date"}</span></td>
            <td class="name">{e.description}</td>
            <td class="num">{e.sharesBefore === e.sharesAfter ? e.sharesAfter : `${e.sharesBefore} → ${e.sharesAfter}`}</td>
            <td class="num">{e.cash ? usd(e.cash) : "—"}</td>
            <td class="num">{e.spinShares ? `${e.spinShares} ${e.spinTicker}` : "—"}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <div class="note">
    <p>
      A dividend is fixed on the ex-date (shares held at the previous close) and paid on the pay date. Splits change the share
      count on the ex-date; a fractional share is paid as cash in lieu at that day's close. Spin-off shares arrive on the pay
      date, with any fraction in cash at the spin-off price.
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
  .narrative .badge {
    padding: 10px 14px;
    border-left: 4px solid var(--accent);
    background: #f0f4ff;
    font-size: 15px;
  }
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
  td.name {
    font-family: var(--sans);
    white-space: normal;
  }
  .tag {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--muted);
  }
  tr.pay td {
    background: #fafbfc;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
