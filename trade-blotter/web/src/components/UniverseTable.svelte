<!-- The tradable universe: the recorded securities, their last recorded
     price and date (the ±10% check's reference) and the settle
     convention. -->
<script lang="ts">
  import type { UniverseSecurity } from "$lib/blotter/trade";
  import { kindOf, SETTLEMENT_LAG } from "$lib/blotter/trade";
  import { productLabel } from "$lib/blotter/format";

  export let universe: UniverseSecurity[];
</script>

<section class="card" aria-labelledby="universe-title">
  <div class="card-top">
    <h2 id="universe-title">Universe</h2>
    <span class="note">Security.Search + Price.Search (recorded)</span>
  </div>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th>Identifier</th>
          <th>Security</th>
          <th>Product</th>
          <th class="num">Last price</th>
          <th>Price date</th>
          <th>Settles</th>
        </tr>
      </thead>
      <tbody>
        {#each universe as u (u.securityId)}
          {@const kind = kindOf(u.productType)}
          <tr data-universe={u.identifier}>
            <td>{u.identifier}</td>
            <td>{u.label}</td>
            <td>{productLabel(u.productType)}</td>
            <td class="num">{u.lastPrice ?? "–"}</td>
            <td>{u.lastPriceDate ?? "–"}</td>
            <td>{kind ? `T+${SETTLEMENT_LAG[kind]}` : "–"}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
