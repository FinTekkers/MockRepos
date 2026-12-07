<!-- The blotter: every trade booked in the portfolio (Transaction.Search),
     newest first. -->
<script lang="ts">
  import type { BlotterRow } from "$lib/server/blotter-page";
  import { qty, usd } from "$lib/blotter/format";

  export let rows: BlotterRow[];
</script>

<section class="card" aria-labelledby="blotter-title">
  <div class="card-top">
    <h2 id="blotter-title">Blotter</h2>
    <span class="note">Transaction.Search · newest first</span>
  </div>
  {#if rows.length}
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Booked (UTC)</th>
            <th>Side</th>
            <th>Security</th>
            <th class="num">Quantity</th>
            <th class="num">Price</th>
            <th class="num">Notional</th>
            <th>Trade</th>
            <th>Settle</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.id)}
            <tr data-id={r.id}>
              <td>{r.bookedAt.slice(0, 19).replace("T", " ")}</td>
              <td class="side {r.side}">{r.side}</td>
              <td>{r.identifier} <span class="muted">{r.label}</span></td>
              <td class="num">{qty(r.quantity)}</td>
              <td class="num">{r.price}</td>
              <td class="num">{usd(r.notional)}</td>
              <td>{r.tradeDate}</td>
              <td>{r.settleDate}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <p class="unavailable">No trades booked yet.</p>
  {/if}
</section>

<style>
  .side.BUY {
    color: var(--ok);
    font-weight: 500;
  }
  .side.SELL {
    color: var(--breach);
    font-weight: 500;
  }
</style>
