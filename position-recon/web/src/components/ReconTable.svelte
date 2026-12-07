<!-- The break table: one row per security, filtered by category and sorted
     ($lib/recon/view.ts). Matched rows are collapsed by default; "Show
     matched" lists them under the breaks. Differences are custodian − trader.
     Market values are shown to the dollar; the exact value is the cell's
     tooltip. -->
<script lang="ts">
  import { CATEGORIES, type ReconRow } from "$lib/recon/reconcile";
  import {
    CATEGORY_LABELS,
    SORT_LABELS,
    filterRows,
    fmt,
    fmtDiff,
    sortRows,
    type CategoryFilter,
    type SortDir,
    type SortKey,
  } from "$lib/recon/view";

  export let rows: ReconRow[];

  let filter: CategoryFilter = "BREAKS";
  let sortKey: SortKey = "marketValueDiff";
  let sortDir: SortDir = "desc";
  let showMatched = false;

  $: matched = rows.filter((r) => r.category === "MATCHED").length;
  $: shown = sortRows(filterRows(rows, filter, showMatched), sortKey, sortDir);
  const sortKeys = Object.keys(SORT_LABELS) as SortKey[];
</script>

<section aria-labelledby="breaks-title" class="breaks">
  <div class="top">
    <h2 id="breaks-title">Breaks</h2>
    <div class="controls">
      <label>
        <span>Category</span>
        <select bind:value={filter} aria-label="Category">
          <option value="BREAKS">All breaks</option>
          {#each CATEGORIES as c}
            <option value={c}>{CATEGORY_LABELS[c]}</option>
          {/each}
          <option value="ALL">Everything</option>
        </select>
      </label>
      <label>
        <span>Sort by</span>
        <select bind:value={sortKey} aria-label="Sort by">
          {#each sortKeys as k}
            <option value={k}>{SORT_LABELS[k]}</option>
          {/each}
        </select>
      </label>
      <button
        type="button"
        class="dir"
        aria-label="Sort direction"
        on:click={() => (sortDir = sortDir === "asc" ? "desc" : "asc")}
        >{sortDir === "asc" ? "Ascending" : "Descending"}</button
      >
    </div>
  </div>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th scope="col">Security</th>
          <th scope="col" class="num">Trader qty</th>
          <th scope="col" class="num">Custodian qty</th>
          <th scope="col" class="num">Qty diff</th>
          <th scope="col" class="num">Trader MV</th>
          <th scope="col" class="num">Custodian MV</th>
          <th scope="col" class="num">MV diff</th>
          <th scope="col" class="cat-col">Category</th>
        </tr>
      </thead>
      <tbody>
        {#each shown as row (row.key)}
          <tr data-category={row.category}>
            <td>
              {row.key.replace(/^CUSIP /, "")}
              <span class="sub">{row.productType}</span>
              <span class="sub">{row.maturityDate ?? "—"}</span>
              {#if row.custodian && row.custodian.keySource !== "CUSIP" && row.custodian.keySource !== row.trader?.keySource}
                <span class="sub">custodian: {row.custodian.identifier}</span>
              {/if}
            </td>
            <td class="num">{fmt(row.trader?.quantity ?? null)}</td>
            <td class="num">{fmt(row.custodian?.quantity ?? null)}</td>
            <td class="num">{fmtDiff(row.quantityDiff)}</td>
            <td class="num" title={row.trader?.marketValue ?? ""}>{fmt(row.trader?.marketValue ?? null)}</td>
            <td class="num" title={row.custodian?.marketValue ?? ""}>{fmt(row.custodian?.marketValue ?? null)}</td>
            <td class="num" title={row.marketValueDiff ?? ""}>{fmtDiff(row.marketValueDiff)}</td>
            <td>
              <span class="cat" class:ok={row.category === "MATCHED"}>{CATEGORY_LABELS[row.category]}</span>
              <span class="sub reason">{row.reason}</span>
            </td>
          </tr>
        {:else}
          <tr><td colspan="8" class="empty">No rows in this category.</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if filter === "BREAKS" && matched > 0}
    <div class="footer">
      <button type="button" on:click={() => (showMatched = !showMatched)}
        >{showMatched ? "Hide" : "Show"} {matched} matched</button
      >
    </div>
  {/if}
</section>

<style>
  .breaks {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    overflow: hidden;
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    flex-wrap: wrap;
    gap: 12px;
    padding: 18px 22px;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 8px 12px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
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
  }
  .table-scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
    min-width: 900px;
  }
  thead tr {
    background: #f8f9fb;
    text-align: left;
  }
  th {
    padding: 12px 10px;
    font-weight: 600;
    color: var(--muted);
    font-size: 13px;
  }
  tbody {
    font-family: var(--mono);
  }
  tbody tr {
    border-top: 1px solid #eef0f3;
  }
  td {
    padding: 10px;
    vertical-align: top;
  }
  th:first-child,
  td:first-child {
    padding-left: 22px;
  }
  th:last-child,
  td:last-child {
    padding-right: 22px;
  }
  .cat-col {
    min-width: 130px;
  }
  .num {
    text-align: right;
    white-space: nowrap;
  }
  .sub {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    color: var(--muted);
  }
  .cat {
    white-space: nowrap;
    font-family: var(--sans);
    font-weight: 600;
    color: #b42318;
  }
  .cat.ok {
    color: #067647;
  }
  .empty {
    color: var(--muted);
  }
  .footer {
    padding: 14px 22px;
    border-top: 1px solid var(--line);
  }
</style>
