<!-- The drill-down: every cash flow in the selected month, largest first. -->
<script lang="ts">
  import type { CashFlow, LadderRow } from "$lib/ladder/cashflows";
  import { dollars, monthLabel, typeLabel, usd } from "$lib/ladder/format";

  export let month: string;
  export let row: LadderRow | undefined;
  export let flows: CashFlow[];
</script>

<section class="card" aria-labelledby="flows-title">
  <div class="card-top">
    <h2 id="flows-title">{monthLabel(month)}</h2>
    {#if row}
      <span class="note">
        {usd(row.total)}: principal {usd(row.principal)}, coupons {usd(row.coupon)} · {flows.length} cash flows
      </span>
    {/if}
  </div>
  {#if flows.length}
    <div class="table-scroll">
      <table>
        <thead>
          <tr><th>Date</th><th>CUSIP</th><th>Type</th><th>Cash flow</th><th class="num">Amount</th></tr>
        </thead>
        <tbody>
          {#each flows as f}
            <tr>
              <td>{f.date}</td>
              <td>{f.cusip}</td>
              <td>{typeLabel(f.productType)}</td>
              <td>{f.kind === "COUPON" ? "Coupon" : "Principal"}</td>
              <td class="num" title={dollars(f.amount)}>{usd(f.amount)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <p class="unavailable">No cash flows in this month.</p>
  {/if}
</section>
