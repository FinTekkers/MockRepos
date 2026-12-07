<!-- The alert log: rejected trades and limit breaches, newest first, as the
     server keeps them (and appends them to outbox/alerts.jsonl). -->
<script lang="ts">
  import type { Alert } from "$lib/server/alerts";
  import { face } from "$lib/risk/format";

  export let alerts: Alert[];
</script>

<section class="card" aria-labelledby="alerts-title">
  <div class="card-top">
    <h2 id="alerts-title">Alert log</h2>
    <span class="note">{alerts.length} alert{alerts.length === 1 ? "" : "s"}, newest first</span>
  </div>
  {#if alerts.length}
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">Time (UTC)</th>
            <th scope="col">Kind</th>
            <th scope="col">Trade</th>
            <th scope="col">Reason</th>
          </tr>
        </thead>
        <tbody>
          {#each alerts as a}
            <tr class={a.kind === "TRADE_REJECTED" ? "breach" : "warn"}>
              <td class="muted">{a.at.replace("T", " ").slice(0, 19)}</td>
              <td>{a.kind}</td>
              <td>{a.trade ? `${a.trade.side} ${face(a.trade.quantity)} ${a.trade.cusip ?? ""}` : "—"}</td>
              <td>{a.reason}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <p class="unavailable">No alerts.</p>
  {/if}
</section>
