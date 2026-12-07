<!-- What the ladder leaves out, and why (FRN interest, the cash row). -->
<script lang="ts">
  import type { Exclusion } from "$lib/ladder/cashflows";
  import { typeLabel, usd } from "$lib/ladder/format";

  export let excluded: Exclusion[];
</script>

<section class="card" aria-labelledby="excluded-title">
  <div class="card-top">
    <h2 id="excluded-title">Not projected</h2>
    <span class="note">{excluded.length} positions</span>
  </div>
  <div class="table-scroll">
    <table>
      <thead>
        <tr><th>CUSIP</th><th>Type</th><th>Maturity</th><th class="num">Face</th><th>What is left out</th></tr>
      </thead>
      <tbody>
        {#each excluded as x}
          <tr>
            <td>{x.cusip}</td>
            <td>{typeLabel(x.productType)}</td>
            <td>{x.maturity || "—"}</td>
            <td class="num">{usd(x.face)}</td>
            <td class="muted">{x.reason}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
