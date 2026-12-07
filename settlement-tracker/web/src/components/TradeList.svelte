<!-- Every trade, filterable by status, asset class, counterparty and text
     (id, identifier or description). Filtering runs in the browser with
     the tracker's filterTrades. -->
<script lang="ts">
  import { filterTrades, STATUSES, type AssetClass, type Status, type TradeRow } from "$lib/settlement/tracker";
  import { ASSET_LABELS } from "$lib/settlement/format";
  import TradeTable from "./TradeTable.svelte";

  export let rows: TradeRow[];
  export let counterparties: string[];

  let status: Status | "ALL" = "ALL";
  let assetClass: AssetClass | "ALL" = "ALL";
  let counterparty = "ALL";
  let query = "";

  $: shown = filterTrades(rows, { status, assetClass, counterparty, query });
</script>

<section class="card" aria-labelledby="list-title">
  <div class="card-top">
    <h2 id="list-title">Trades</h2>
    <span class="note">{shown.length} of {rows.length} shown</span>
  </div>
  <div class="filters">
    <label>
      <span>Status</span>
      <select bind:value={status}>
        <option value="ALL">All</option>
        {#each STATUSES as s}<option value={s}>{s}</option>{/each}
      </select>
    </label>
    <label>
      <span>Asset class</span>
      <select bind:value={assetClass}>
        <option value="ALL">All</option>
        {#each Object.entries(ASSET_LABELS) as [k, v]}<option value={k}>{v}</option>{/each}
      </select>
    </label>
    <label>
      <span>Counterparty</span>
      <select bind:value={counterparty}>
        <option value="ALL">All</option>
        {#each counterparties as c}<option value={c}>{c}</option>{/each}
      </select>
    </label>
    <label>
      <span>Search</span>
      <input type="search" placeholder="ID, CUSIP, ticker…" bind:value={query} />
    </label>
  </div>
  <TradeTable rows={shown} empty="No trades match these filters." />
</section>

<style>
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 16px;
    padding: 16px 22px;
    border-bottom: 1px solid var(--line);
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: var(--muted);
  }
  select,
  input {
    min-height: 38px;
    box-sizing: border-box;
    padding: 0 10px;
    border: 1px solid #c9cfd8;
    border-radius: 8px;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    background: #ffffff;
  }
</style>
