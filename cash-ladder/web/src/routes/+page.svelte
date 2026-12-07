<!-- Cash-flow ladder (starter). Every coupon and principal payment the SOMA
     Treasury holdings are scheduled to make in the next ten years, by month:
     a stacked bar chart, the drill-down into one month, the monthly table
     and what is not projected. Data from ./+page.server.ts. -->
<script lang="ts">
  import type { LadderPageData } from "$lib/server/ladder-page";
  import { monthLabel, usd } from "$lib/ladder/format";
  import LadderChart from "../components/LadderChart.svelte";
  import MonthFlows from "../components/MonthFlows.svelte";
  import LadderTable from "../components/LadderTable.svelte";
  import Excluded from "../components/Excluded.svelte";

  export let data: LadderPageData;
</script>

<svelte:head>
  <title>SOMA cash-flow ladder · Fintekkers</title>
</svelte:head>

<header class="card intro">
  <h1>SOMA cash-flow ladder</h1>
  {#if data.ok}
    <p class="lede">
      {data.portfolio}, as of {data.asOf}: every scheduled coupon and principal payment from {monthLabel(
        data.rows[0].month
      )} to {monthLabel(data.rows[data.rows.length - 1].month)}. TIPS are projected on today's indexed principal with
      zero inflation from here on; FRN interest is not projected.
    </p>
    <dl>
      <div><dt>Positions</dt><dd>{data.positions}</dd></div>
      <div><dt>Total, 10 years</dt><dd>{usd(data.totals.total)}</dd></div>
      <div><dt>Principal</dt><dd>{usd(data.totals.principal)}</dd></div>
      <div><dt>Coupons</dt><dd>{usd(data.totals.coupon)}</dd></div>
    </dl>
  {:else}
    <p class="lede" role="alert">{data.error}</p>
  {/if}
</header>

{#if data.ok}
  <section class="card chart" aria-labelledby="chart-title">
    <div class="card-top">
      <h2 id="chart-title">Cash flows by month</h2>
      <span class="note">Largest: {#each data.largest as l, i}{i ? ", " : ""}<a href="?month={l.month}" data-sveltekit-noscroll>{monthLabel(l.month)}</a> {usd(l.total)}{/each}</span>
    </div>
    <div class="plot"><LadderChart rows={data.rows} selected={data.month} /></div>
  </section>
  <MonthFlows month={data.month} row={data.rows.find((r) => r.month === data.month)} flows={data.monthFlows} />
  <LadderTable rows={data.rows} selected={data.month} />
  <Excluded excluded={data.excluded} />
{/if}

<style>
  .intro {
    padding: 22px;
  }
  h1 {
    margin: 0 0 8px;
    font-size: 28px;
    font-weight: 700;
  }
  .lede {
    margin: 0 0 16px;
    color: var(--muted);
    font-size: 15px;
    line-height: 1.5;
  }
  dl {
    display: flex;
    flex-wrap: wrap;
    gap: 16px 32px;
    margin: 0;
  }
  dt {
    font-size: 13px;
    color: var(--muted);
  }
  dd {
    margin: 4px 0 0;
    font-family: var(--mono);
    font-size: 16px;
    font-weight: 500;
  }
  .plot {
    padding: 16px 22px 18px;
  }
  .note a {
    color: var(--accent);
    text-decoration: none;
  }
</style>
