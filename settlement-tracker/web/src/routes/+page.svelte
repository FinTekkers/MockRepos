<!-- Settlement tracker (starter). Summary tiles, fails ageing, today's
     settlements and the filterable trade list, over SYNTHETIC trades. Data
     from ./+page.server.ts. -->
<script lang="ts">
  import type { TrackerPageData } from "$lib/server/tracker-page";
  import { usd, usdCents, ASSET_LABELS } from "$lib/settlement/format";
  import AgingTable from "../components/AgingTable.svelte";
  import TradeTable from "../components/TradeTable.svelte";
  import TradeList from "../components/TradeList.svelte";

  export let data: TrackerPageData;
  $: s = data.summary;
</script>

<svelte:head>
  <title>Settlement tracker · Fintekkers</title>
</svelte:head>

<header class="card intro">
  <h1>Settlement tracker <span class="synthetic">SYNTHETIC DATA</span></h1>
  <p class="lede">
    As of <strong>{data.asOf}</strong>. The trades are synthetic (<code>data/trades.json</code>); expected settle
    dates are T+1 (some T+2) on a US business-day calendar. Penalties are an
    <strong>illustrative CSDR-style estimate</strong>:
    {#each Object.entries(data.rates) as [k, bp], i}{i ? ", " : ""}{ASSET_LABELS[k]} {bp} bp{/each} of value per
    business day failed. They are not regulatory rates.
  </p>
  <dl class="tiles">
    <div data-tile="due-today">
      <dt>Due today</dt>
      <dd>{s.dueToday.count}</dd>
      <dd class="sub">{usd(s.dueToday.value)}</dd>
    </div>
    <div data-tile="settled-today">
      <dt>Settled today</dt>
      <dd>{s.settledToday.count}</dd>
      <dd class="sub">{usd(s.settledToday.value)}</dd>
    </div>
    <div data-tile="failing" class:alert={s.failing.count > 0}>
      <dt>Failing</dt>
      <dd>{s.failing.count}</dd>
      <dd class="sub">{usd(s.failing.value)}</dd>
    </div>
    <div data-tile="upcoming">
      <dt>Upcoming</dt>
      <dd>{s.upcoming.count}</dd>
      <dd class="sub">{usd(s.upcoming.value)}</dd>
    </div>
    <div data-tile="penalties">
      <dt>Penalties (est.)</dt>
      <dd>{usdCents(s.openPenalties)}</dd>
      <dd class="sub">open fails · {usdCents(s.latePenalties)} on late settlements</dd>
    </div>
  </dl>
</header>

<AgingTable lines={data.aging} />

<section class="card" aria-labelledby="today-title">
  <div class="card-top">
    <h2 id="today-title">Today's settlements</h2>
    <span class="note">Expected to settle {data.asOf}</span>
  </div>
  <TradeTable rows={data.today} empty="Nothing is due to settle today." />
</section>

<TradeList rows={data.rows} counterparties={data.counterparties} />

<style>
  .intro {
    padding: 22px;
  }
  h1 {
    margin: 0 0 8px;
    font-size: 28px;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }
  .lede {
    margin: 0 0 18px;
    color: var(--muted);
    font-size: 15px;
    line-height: 1.5;
  }
  code {
    font-family: var(--mono);
    font-size: 13px;
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px;
    margin: 0;
  }
  .tiles > div {
    padding: 14px 16px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: #fbfcfd;
  }
  .tiles > div.alert {
    border-color: #fecaca;
    background: var(--breach-bg);
  }
  dt {
    font-size: 13px;
    color: var(--muted);
  }
  dd {
    margin: 6px 0 0;
    font-family: var(--mono);
    font-size: 22px;
    font-weight: 500;
  }
  dd.sub {
    margin-top: 2px;
    font-size: 13px;
    color: var(--muted);
    font-weight: 400;
  }
</style>
