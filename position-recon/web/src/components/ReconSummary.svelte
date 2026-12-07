<!-- Summary tiles: positions on each side, a count per category, and the
     total absolute market value difference (custodian − trader, summed
     without sign; a missing side counts as 0). -->
<script lang="ts">
  import { CATEGORIES, type ReconSummary } from "$lib/recon/reconcile";
  import { CATEGORY_LABELS, fmtMillions } from "$lib/recon/view";

  export let summary: ReconSummary;
  export let traderLabel: string;
  export let custodianLabel: string;
  export let asOf: string;
</script>

<section aria-labelledby="summary-title" class="summary">
  <div class="top">
    <h2 id="summary-title">Summary</h2>
    <span class="as-of"
      >{traderLabel}: {summary.traderPositions} positions · {custodianLabel}: {summary.custodianPositions}
      positions · as of {asOf}</span
    >
  </div>
  <div class="tiles">
    {#each CATEGORIES as category}
      <div class="tile" class:break={category !== "MATCHED" && summary.counts[category] > 0} data-category={category}>
        <span class="figure">{summary.counts[category]}</span>
        <span class="label">{CATEGORY_LABELS[category]}</span>
        {#if category === "MATCHED" && summary.matchedWithDiff > 0}
          <span class="note">{summary.matchedWithDiff} within tolerance</span>
        {/if}
      </div>
    {/each}
    <div class="tile" data-category="MV_DIFF">
      <span class="figure money" title={summary.totalAbsMarketValueDiff}>${fmtMillions(summary.totalAbsMarketValueDiff)}M</span>
      <span class="label">Total |MV difference|</span>
    </div>
  </div>
</section>

<style>
  .summary {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 18px 22px 22px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .top {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  h2 {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
  }
  .as-of {
    font-family: var(--mono);
    font-size: 13px;
    color: var(--muted);
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 12px;
  }
  .tile {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .tile.break {
    border-color: #f0b4a8;
    background: #fff7f5;
  }
  .figure {
    font-family: var(--mono);
    font-size: 24px;
    font-weight: 500;
    color: var(--accent);
  }
  .figure.money {
    font-size: 20px;
    line-height: 30px;
    white-space: nowrap;
  }
  .tile.break .figure {
    color: #b42318;
  }
  .label {
    font-size: 14px;
    font-weight: 600;
  }
  .note {
    font-size: 13px;
    color: var(--muted);
  }
</style>
