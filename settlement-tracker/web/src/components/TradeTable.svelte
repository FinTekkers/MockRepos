<!-- A table of tracked trades: expected settle date, status, value, fail
     age and penalty estimate. Used for today's settlements and the trade
     list. Failed rows are red. -->
<script lang="ts">
  import type { TradeRow } from "$lib/settlement/tracker";
  import { qty, usd, usdCents } from "$lib/settlement/format";

  export let rows: TradeRow[];
  export let empty = "No trades.";
</script>

{#if rows.length}
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th>Trade</th>
          <th>Security</th>
          <th>Side</th>
          <th class="num">Quantity</th>
          <th class="num">Price</th>
          <th class="num">Value</th>
          <th>Counterparty</th>
          <th>Traded</th>
          <th>Expected settle</th>
          <th>Status</th>
          <th class="num">Days failed</th>
          <th class="num">Penalty (est.)</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as r (r.id)}
          <tr data-trade={r.id} data-status={r.status} class:failed={r.status === "FAILED"}>
            <td>{r.id}</td>
            <td>{r.identifier} <span class="muted">{r.description}</span></td>
            <td>{r.side}</td>
            <td class="num">{qty(r.quantity)}</td>
            <td class="num">{r.price}</td>
            <td class="num">{usd(r.value)}</td>
            <td>{r.counterparty}</td>
            <td>{r.tradeDate}</td>
            <td>{r.expectedSettle}{r.settlementCycle ? ` (T+${r.settlementCycle})` : ""}</td>
            <td>
              <span class="badge {r.status}">{r.status}</span>
              {#if r.status === "FAILED" && r.failReason}<span class="muted reason">{r.failReason}</span>{/if}
              {#if r.status === "SETTLED" && r.settledOn !== r.expectedSettle}<span class="muted reason">settled {r.settledOn}</span>{/if}
            </td>
            <td class="num">{r.failDays || ""}</td>
            <td class="num">{r.penalty ? usdCents(r.penalty) : ""}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else}
  <p class="unavailable">{empty}</p>
{/if}

<style>
  .reason {
    display: block;
    margin-top: 4px;
    font-size: 12px;
    font-family: var(--sans);
  }
  td {
    white-space: nowrap;
  }
</style>
