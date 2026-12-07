<!-- TIPS breakeven starter: breakeven inflation by TIPS maturity, from
     FedInvest clean prices on one day. The server load brings the
     securities, prices and CPI-U; every number here comes from
     buildBreakevens ($lib/breakeven/breakeven.ts). Styling follows the
     other MockRepos pages (ft-theme tokens, cards, mono tables). -->
<script lang="ts">
  import PlotlyChart from "../components/PlotlyChart.svelte";
  import { buildBreakevens } from "$lib/breakeven/breakeven";
  import type { BreakevenPageData } from "$lib/breakeven/types";
  import {
    SHORT_YEARS,
    bp,
    breakevenChart,
    dateLabel,
    monthLabel,
    pct,
    yieldsChart,
  } from "$lib/breakeven/view";

  export let data: BreakevenPageData;

  let includeShort = false;

  $: result = buildBreakevens(data);
  $: charted = result.rows.filter((r) => includeShort || r.years >= SHORT_YEARS);
  $: be = breakevenChart(charted);
  $: yc = yieldsChart(charted);
  $: tenYear = result.rows.find((r) => r.years >= 9 && r.years <= 10.5 && r.nominalHow !== "extrapolated");
</script>

<svelte:head>
  <title>TIPS breakeven · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="be-title">
  <h2 id="be-title" class="section-title">TIPS breakeven inflation</h2>
  <p>
    Breakeven inflation is the nominal Treasury yield minus the TIPS real
    yield at the same maturity: the average CPI-U inflation at which a TIPS
    and a nominal note would earn the same. Yields come from FedInvest
    end-of-day clean prices on {dateLabel(data.priceDate)}; nominal yields are
    interpolated to each TIPS maturity.
  </p>
  {#if tenYear}
    <p class="summary" data-testid="headline">
      {tenYear.cusip} ({dateLabel(tenYear.maturity)}): real {pct(tenYear.realYield)},
      nominal {pct(tenYear.nominalYield)}, breakeven {bp(tenYear.breakeven)} bp
    </p>
  {/if}
  <p class="status" data-testid="facts">
    Settlement {dateLabel(result.settlement)} ·
    {#if result.referenceCpi}
      reference CPI {result.referenceCpi.value.toFixed(5)} (CPI-U {monthLabel(result.referenceCpi.months[0])}
      and {monthLabel(result.referenceCpi.months[1])}) ·
    {/if}
    {result.rows.length} TIPS, {data.nominals.length} notes and bonds priced
    {#if data.unpriced.tips + data.unpriced.nominals}
      ({data.unpriced.tips + data.unpriced.nominals} outstanding without a price that day)
    {/if}
  </p>
  {#each data.errors as e}
    <p class="status" role="alert">Unavailable: {e}</p>
  {/each}
  <label class="check">
    <input type="checkbox" bind:checked={includeShort} data-testid="include-short" />
    Chart TIPS maturing within {SHORT_YEARS} year (noisy: carry and seasonal CPI dominate)
  </label>
</article>

<section class="card block" aria-labelledby="chart-be">
  <h3 id="chart-be" class="panel-title">Breakeven by maturity</h3>
  <PlotlyChart
    data={be.data}
    layout={be.layout}
    label="Breakeven inflation in basis points by TIPS maturity"
    testid="breakeven-chart"
  />
</section>

<section class="card block" aria-labelledby="chart-y">
  <h3 id="chart-y" class="panel-title">Nominal and real yields</h3>
  <PlotlyChart
    data={yc.data}
    layout={yc.layout}
    label="Interpolated nominal yield and TIPS real yield by TIPS maturity"
    testid="yields-chart"
  />
</section>

<section class="card block" aria-labelledby="table-title">
  <h3 id="table-title" class="panel-title">By TIPS</h3>
  <div class="table-wrap">
    <table data-testid="breakeven-table">
      <thead>
        <tr>
          <th>CUSIP</th>
          <th class="num">Coupon</th>
          <th>Maturity</th>
          <th class="num">Real price</th>
          <th class="num">Index ratio</th>
          <th class="num">Adj. price</th>
          <th class="num">Real yield</th>
          <th class="num">Nominal yield</th>
          <th>From</th>
          <th class="num">Breakeven (bp)</th>
        </tr>
      </thead>
      <tbody>
        {#each result.rows as r (r.cusip)}
          <tr class:short={r.years < SHORT_YEARS}>
            <td>{r.cusip}</td>
            <td class="num">{r.coupon.toFixed(3)}%</td>
            <td>{dateLabel(r.maturity)}</td>
            <td class="num">{r.price.toFixed(5)}</td>
            <td class="num">{r.indexRatio.toFixed(5)}</td>
            <td class="num">{r.adjustedPrice.toFixed(4)}</td>
            <td class="num">{pct(r.realYield)}</td>
            <td class="num">{pct(r.nominalYield)}</td>
            <td title={r.nominalFrom.join(", ")}>{r.nominalHow}</td>
            <td class="num">{bp(r.breakeven)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if result.skipped.length}
    <ul class="skipped">
      {#each result.skipped as s}<li>{s.cusip}: {s.reason}</li>{/each}
    </ul>
  {/if}
  <div class="note">
    <p>
      Prices are per 100 face; a TIPS's real price is before the index ratio.
      Grey rows mature within {SHORT_YEARS} year. "From" says whether the
      nominal yield is an exact maturity match, interpolated between the two
      nearest nominal maturities, or extrapolated flat (hover for the CUSIPs).
      A plain yield difference: no Fisher term, no deflation floor, no
      liquidity adjustment.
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
  .check {
    display: inline-flex;
    gap: 8px;
    align-items: center;
    font-size: 14px;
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
  tr.short td {
    color: var(--muted);
  }
  .skipped {
    margin: 0;
    padding-left: 18px;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
