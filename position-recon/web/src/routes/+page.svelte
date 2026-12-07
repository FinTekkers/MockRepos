<!-- Position reconciliation: the trader book against the custodian view.
     The server load (./+page.server.ts) makes two Position.Search calls,
     one per picked portfolio, and reconciles them ($lib/recon/reconcile.ts).
     The picker is a plain GET form, so every selection is a URL. -->
<script lang="ts">
  import ReconSummary from "../components/ReconSummary.svelte";
  import ReconTable from "../components/ReconTable.svelte";
  import type { ReconPage } from "$lib/server/recon-load";

  export let data: ReconPage;

  $: labelOf = (name: string) =>
    data.portfolios.find((p) => p.name === name)?.label ?? name;
</script>

<svelte:head>
  <title>Position reconciliation · Fintekkers</title>
</svelte:head>

<article class="card intro">
  <div class="intro-text">
    <h1 class="section-title">Position reconciliation</h1>
    <p>
      Two position queries, one per portfolio, matched security by security:
      the trader book (cut on trade date) against the custodian's view (cut
      on settlement date). Every difference is classified as missing on one
      side, a quantity break or a price break; differences inside tolerance
      count as matched.
    </p>
  </div>
  <form method="GET" class="picker">
    <label>
      <span>Trader portfolio</span>
      <select name="trader" value={data.selection.trader}>
        {#each data.portfolios as p}
          <option value={p.name}>{p.label} · {p.name}</option>
        {/each}
      </select>
    </label>
    <label>
      <span>Custodian portfolio</span>
      <select name="custodian" value={data.selection.custodian}>
        {#each data.portfolios as p}
          <option value={p.name}>{p.label} · {p.name}</option>
        {/each}
      </select>
    </label>
    <label>
      <span>As of</span>
      <select name="asOf" value={data.selection.asOf}>
        {#each data.asOfs as d}
          <option value={d}>{d}</option>
        {/each}
      </select>
    </label>
    <button type="submit">Reconcile</button>
  </form>
  <p class="tolerance">
    Tolerance: quantity {data.tolerance.quantity === "0" ? "exact" : `±${data.tolerance.quantity}`},
    price ±{data.tolerance.price} per 100, market value ±{data.tolerance.marketValueBp} bp.
    Matched on CUSIP (a US ISIN maps to its CUSIP).
  </p>
</article>

{#if data.recon.ok}
  <ReconSummary
    summary={data.recon.data.summary}
    traderLabel={labelOf(data.selection.trader)}
    custodianLabel={labelOf(data.selection.custodian)}
    asOf={data.selection.asOf}
  />
  <ReconTable rows={data.recon.data.rows} />
{:else}
  <p class="card unavailable">{data.recon.message}</p>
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
  .intro {
    padding: clamp(24px, 4vw, 40px);
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .intro-text {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 46em;
  }
  .intro-text p {
    margin: 0;
    font-size: 17px;
    line-height: 1.65;
    color: #33404f;
  }
  .picker {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px 16px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  label span {
    font-family: var(--mono);
    font-size: 12px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  select,
  button {
    min-height: 40px;
    box-sizing: border-box;
    padding: 0 12px;
    border: 1px solid #c9cfd8;
    border-radius: 8px;
    background: #ffffff;
    font-family: inherit;
    font-size: 14px;
    color: var(--ink);
    max-width: 100%;
  }
  button {
    background: var(--accent);
    border-color: var(--accent);
    color: #ffffff;
    font-weight: 600;
    padding: 0 18px;
    cursor: pointer;
  }
  button:hover {
    background: var(--accent-hover);
  }
  .tolerance {
    margin: 0;
    font-family: var(--mono);
    font-size: 13px;
    color: var(--muted);
  }
  .unavailable {
    margin: 0;
    padding: 18px 22px;
    font-size: 15px;
    color: var(--muted);
  }
</style>
