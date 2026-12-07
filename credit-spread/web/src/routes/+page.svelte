<!-- Credit-spread starter: the CoreWeave 9.25% 2030 notes against the
     Treasury curve on each recorded date: yield, G-spread, Z-spread, as a
     chart and a table. Every number comes from spreadHistory
     ($lib/spread/spread.ts), run in the browser on the server load's data.
     Styling is yield-curve's page (ft-theme tokens, cards, mono tables). -->
<script lang="ts">
  import SpreadChart, { type Series } from "../components/SpreadChart.svelte";
  import { spreadHistory, toBp, type SpreadHistory } from "$lib/spread/spread";
  import { dateLabel, formatBp, formatPct, formatPrice } from "$lib/curve/format";
  import type { SpreadPageData } from "$lib/curve/types";

  export let data: SpreadPageData;

  let built: { history?: SpreadHistory; error?: string };
  $: built = (() => {
    if (data.error || !data.bond) return { error: data.error ?? "no bond" };
    try {
      return { history: spreadHistory(data.bond, data.closes, data.securities, data.dates) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  })();
  $: rows = built.history?.rows ?? [];
  $: first = rows[0];
  $: last = rows[rows.length - 1];
  $: series = [
    { label: "Z-spread", color: "#1d4ed8", values: rows.map((r) => toBp(r.zSpread)) },
    { label: "G-spread", color: "#8a94a3", dashed: true, values: rows.map((r) => toBp(r.gSpread)) },
  ] as Series[];
  $: newestFirst = [...rows].reverse();
  $: worstReprice = Math.max(0, ...rows.map((r) => Math.abs(r.repriced - r.dirty)));
</script>

<svelte:head>
  <title>Credit spread · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="cs-title">
  <h2 id="cs-title" class="section-title">Credit spread: {data.bond?.name ?? "CoreWeave 2030"}</h2>
  <p>
    {data.bond?.issuer ?? "CoreWeave"} {data.bond?.coupon}% notes due {data.bond ? dateLabel(data.bond.maturityDate) : ""}
    ({data.bond?.isin}), priced from FinTekkers' recorded iFAST closes, against the US Treasury
    curve built from FedInvest closes on the same day. G-spread is the bond's yield minus the
    Treasury yield at its maturity; Z-spread is the constant spread over the bootstrapped
    Treasury zero curve that reprices the bond.
  </p>
  {#if built.error}
    <p class="status">Unavailable: {built.error}</p>
  {:else if last && first}
    <p class="summary" data-testid="cs-summary">
      {dateLabel(last.date)}: yield {formatPct(last.ytm)} · G {toBp(last.gSpread).toFixed(0)} bp · Z
      {toBp(last.zSpread).toFixed(0)} bp · Z {formatBp(toBp(last.zSpread - first.zSpread))} bp since {dateLabel(first.date)}
    </p>
  {/if}
</article>

{#if rows.length}
  <section class="card block" aria-labelledby="chart-title">
    <h3 id="chart-title" class="panel-title">Spread history, {dateLabel(first.date)} to {dateLabel(last.date)}</h3>
    <SpreadChart dates={rows.map((r) => r.date)} {series} label="G-spread and Z-spread in basis points by date" />
    <div class="note">
      <p>
        I-spread (over swaps) is out of scope: FinTekkers records no swap curve. Spreads are to
        maturity; the notes' calls are ignored.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="table-title">
    <h3 id="table-title" class="panel-title">By date ({rows.length} days)</h3>
    <div class="table-wrap">
      <table data-testid="spread-table">
        <thead>
          <tr>
            <th>Date</th>
            <th class="num">Clean</th>
            <th class="num">Dirty</th>
            <th class="num">Yield</th>
            <th class="num">Tsy yield @ mat.</th>
            <th class="num">Zero @ mat.</th>
            <th class="num">G-spread bp</th>
            <th class="num">Z-spread bp</th>
          </tr>
        </thead>
        <tbody>
          {#each newestFirst as r (r.date)}
            <tr>
              <td>{r.date}</td>
              <td class="num">{formatPrice(r.clean)}</td>
              <td class="num">{r.dirty.toFixed(4)}</td>
              <td class="num">{formatPct(r.ytm)}</td>
              <td class="num">{formatPct(r.treasuryYield)}</td>
              <td class="num">{formatPct(r.zeroRate)}</td>
              <td class="num">{toBp(r.gSpread).toFixed(1)}</td>
              <td class="num">{toBp(r.zSpread).toFixed(1)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Bond: 30/360 accrued and yield, semiannual. Treasuries: street yields from FedInvest
        closes; the yield at maturity is linear between the benchmarks either side (3Y and 5Y). Settlement is
        the price date. At each Z-spread the bond reprices to its dirty price within
        {worstReprice.toExponential(0)} per 100.
        {#if built.history?.skipped.length}
          Skipped (no full Treasury curve):
          {built.history.skipped.map((s) => `${dateLabel(s.date)} (${s.reason})`).join(", ")}.
        {/if}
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
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
    font-weight: 500;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .status {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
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
