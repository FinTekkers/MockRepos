<!-- Positions: the portfolio's net quantity per security (Position.Search,
     derived by the mock from the booked trades), valued at the last
     recorded price. -->
<script lang="ts">
  import type { PositionRow } from "$lib/blotter/trade";
  import { productLabel, qty, usd } from "$lib/blotter/format";

  export let rows: PositionRow[];
  export let total: number;
</script>

<section class="card" aria-labelledby="positions-title">
  <div class="card-top">
    <h2 id="positions-title">Positions</h2>
    <span class="note">Position.Search · DIRECTED_QUANTITY · valued at the last recorded price</span>
  </div>
  {#if rows.length}
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Security</th>
            <th>Product</th>
            <th class="num">Net quantity</th>
            <th class="num">Last price</th>
            <th class="num">Market value</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.securityId)}
            <tr data-security={r.identifier} class:muted={r.quantity === 0}>
              <td>{r.identifier} <span class="muted">{r.label}</span></td>
              <td>{productLabel(r.productType)}</td>
              <td class="num">{r.quantity === 0 ? "0 (flat)" : qty(r.quantity)}</td>
              <td class="num">{r.lastPrice ?? "–"} <span class="muted">{r.lastPriceDate ?? ""}</span></td>
              <td class="num">{usd(r.marketValue)}</td>
            </tr>
          {/each}
          <tr class="total">
            <td colspan="4">Total</td>
            <td class="num">{usd(total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  {:else}
    <p class="unavailable">No positions: book a trade to see one.</p>
  {/if}
</section>

<style>
  .total td {
    font-weight: 600;
  }
</style>
