<!-- Trade blotter (starter). Enter a trade, see it validated and booked in
     the mock ledger, then the blotter and the positions derived from it.
     Data from ./+page.server.ts. -->
<script lang="ts">
  import type { BlotterPageData, BookResult } from "$lib/server/blotter-page";
  import { usd } from "$lib/blotter/format";
  import TradeForm from "../components/TradeForm.svelte";
  import BlotterTable from "../components/BlotterTable.svelte";
  import PositionsTable from "../components/PositionsTable.svelte";
  import UniverseTable from "../components/UniverseTable.svelte";

  export let data: BlotterPageData;
  export let form: BookResult | null = null;
</script>

<svelte:head>
  <title>Trade blotter · Fintekkers</title>
</svelte:head>

<header class="card intro">
  <h1>Trade blotter</h1>
  {#if data.ok}
    <p class="lede">
      Book trades into <strong>{data.portfolio.name}</strong> in an in-memory mock ledger. Securities, last
      prices and the portfolio were recorded from FinTekkers; the book starts empty and is lost when the mock
      stops.
    </p>
    <dl>
      <div><dt>Trades</dt><dd>{data.blotter.length}</dd></div>
      <div><dt>Positions</dt><dd>{data.positions.length}</dd></div>
      <div><dt>Market value</dt><dd>{usd(data.totalMarketValue)}</dd></div>
      <div><dt>Today (New York)</dt><dd>{data.today}</dd></div>
    </dl>
  {:else}
    <p class="lede" role="alert">{data.error}</p>
  {/if}
</header>

{#if data.ok}
  <TradeForm universe={data.universe} portfolios={data.portfolios} today={data.today} result={form} />
  <BlotterTable rows={data.blotter} />
  <PositionsTable rows={data.positions} total={data.totalMarketValue} />
  <UniverseTable universe={data.universe} />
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
</style>
