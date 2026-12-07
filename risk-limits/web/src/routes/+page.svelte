<!-- Risk limits monitor (starter). The book's positions and their risk from
     the valuation service, each limit's utilisation and status, a pre-trade
     safeguard and the alert log. Data from ./+page.server.ts. -->
<script lang="ts">
  import type { RiskPageData, TradeResult } from "$lib/server/risk-page";
  import { usd, years } from "$lib/risk/format";
  import LimitsTable from "../components/risk/LimitsTable.svelte";
  import PositionsTable from "../components/risk/PositionsTable.svelte";
  import TradeForm from "../components/risk/TradeForm.svelte";
  import AlertLog from "../components/risk/AlertLog.svelte";

  export let data: RiskPageData;
  export let form: TradeResult | null = null;

  $: breaches = data.ok ? data.limits.filter((l) => l.status === "BREACH").length : 0;
  $: warnings = data.ok ? data.limits.filter((l) => l.status === "WARN").length : 0;
</script>

<svelte:head>
  <title>Risk limits monitor · Fintekkers</title>
</svelte:head>

<header class="card intro">
  <h1>Risk limits monitor</h1>
  {#if data.ok}
    <p class="lede">
      {data.book.portfolio}, as of {data.book.asOf}. DV01, modified duration and market value per position come
      from the valuation service; the limits are in <code>data/limits.json</code>.
    </p>
    <dl>
      <div><dt>Positions</dt><dd>{data.summary.valued} of {data.summary.positions} valued</dd></div>
      <div><dt>Market value</dt><dd>{usd(data.summary.marketValue)}</dd></div>
      <div><dt>DV01</dt><dd>{usd(data.summary.dv01)}</dd></div>
      <div><dt>Modified duration</dt><dd>{years(data.summary.modifiedDuration)}</dd></div>
      <div>
        <dt>Limits</dt>
        <dd>
          <span class="badge {breaches ? 'BREACH' : warnings ? 'WARN' : 'OK'}"
            >{breaches} breach{breaches === 1 ? "" : "es"}, {warnings} warn</span
          >
        </dd>
      </div>
    </dl>
  {:else}
    <p class="lede" role="alert">{data.error}</p>
  {/if}
</header>

{#if data.ok}
  <LimitsTable limits={data.limits} warnAt={data.warnAt} />
  <TradeForm rows={data.book.rows} warnAt={data.warnAt} result={form} />
  <PositionsTable rows={data.book.rows} limits={data.limits} selection={data.book.selection} />
{/if}
<AlertLog alerts={data.alerts} />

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
  code {
    font-family: var(--mono);
    font-size: 13px;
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
