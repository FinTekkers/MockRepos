<!-- The monthly ladder: coupons, principal, total and cumulative per month.
     Each month links to ?month=YYYY-MM (the drill-down above). -->
<script lang="ts">
  import type { LadderRow } from "$lib/ladder/cashflows";
  import { monthLabel, usd } from "$lib/ladder/format";

  export let rows: LadderRow[];
  export let selected: string;
</script>

<section class="card" aria-labelledby="ladder-title">
  <div class="card-top">
    <h2 id="ladder-title">Monthly ladder</h2>
    <span class="note">{rows.length} months · pick a month to see its cash flows</span>
  </div>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th>Month</th><th class="num">Coupons</th><th class="num">Principal</th><th class="num">Total</th
          ><th class="num">Cumulative</th><th class="num">Flows</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as r}
          <tr class:selected={r.month === selected}>
            <td><a href="?month={r.month}" data-sveltekit-noscroll>{monthLabel(r.month)}</a></td>
            <td class="num">{usd(r.coupon)}</td>
            <td class="num">{usd(r.principal)}</td>
            <td class="num">{usd(r.total)}</td>
            <td class="num">{usd(r.cumulative)}</td>
            <td class="num muted">{r.flows}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  tr.selected {
    background: #eef3ff;
  }
  a {
    color: var(--accent);
    text-decoration: none;
  }
  a:hover {
    text-decoration: underline;
  }
</style>
