<!-- Try a trade: the safeguard's pre-trade check (the route's "trade"
     action). Shows ACCEPTED, or REJECTED with one reason per limit the
     trade would breach or push further over, and the limits as they would
     be after it. Nothing is booked. -->
<script lang="ts">
  import type { BookRow } from "$lib/risk/book";
  import type { TradeResult } from "$lib/server/risk-page";
  import { face, typeLabel } from "$lib/risk/format";
  import LimitsTable from "./LimitsTable.svelte";

  export let rows: BookRow[];
  export let warnAt: number;
  export let result: TradeResult | null = null;

  $: options = rows
    .filter((r) => !r.unvalued)
    .slice()
    .sort((a, b) => a.cusip.localeCompare(b.cusip));
  $: values = result?.values ?? { securityId: options[0]?.securityId ?? "", side: "BUY", quantity: "1000000000" };
</script>

<section class="card" aria-labelledby="trade-title">
  <div class="card-top">
    <h2 id="trade-title">Try a trade</h2>
    <span class="note">Pre-trade check against every limit; nothing is booked</span>
  </div>
  <form method="POST" action="?/trade">
    <label>
      <span>Security</span>
      <select name="securityId" value={values.securityId}>
        {#each options as r (r.securityId)}
          <option value={r.securityId}>{r.cusip} · {typeLabel(r.productType)} {r.maturity} · {face(r.quantity)}</option>
        {/each}
      </select>
    </label>
    <label>
      <span>Side</span>
      <select name="side" value={values.side}>
        <option value="BUY">Buy</option>
        <option value="SELL">Sell</option>
      </select>
    </label>
    <label>
      <span>Face amount</span>
      <input name="quantity" inputmode="numeric" autocomplete="off" value={values.quantity} />
    </label>
    <button type="submit">Check trade</button>
  </form>

  {#if result?.error}
    <p class="outcome error" role="alert">{result.error}</p>
  {:else if result?.decision}
    {@const d = result.decision}
    <div class="outcome {d.accepted ? 'accepted' : 'rejected'}" role="status">
      <p>
        <strong>{d.accepted ? "ACCEPTED" : "REJECTED"}</strong>
        {d.side === "BUY" ? "Buy" : "Sell"} {face(d.quantity)} {d.cusip}{d.accepted
          ? ": within limits, or reduces an exposure already over its limit."
          : ":"}
      </p>
      {#if d.reasons.length}
        <ul>
          {#each d.reasons as reason}
            <li>{reason}</li>
          {/each}
        </ul>
      {/if}
    </div>
    <div class="after">
      <LimitsTable limits={d.after} {warnAt} title="Limits after the trade" note="As if the trade were done" />
    </div>
  {/if}
</section>

<style>
  form {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px 16px;
    padding: 18px 22px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: var(--muted);
  }
  select,
  input {
    min-height: 40px;
    box-sizing: border-box;
    padding: 0 12px;
    border: 1px solid #c9cfd8;
    border-radius: 8px;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    background: #ffffff;
  }
  input {
    width: 180px;
  }
  button {
    min-height: 40px;
    padding: 0 18px;
    border: 0;
    border-radius: 8px;
    background: var(--accent);
    color: #ffffff;
    font-family: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  button:hover {
    background: var(--accent-hover);
  }
  .outcome {
    margin: 0 22px 18px;
    padding: 12px 16px;
    border-radius: 8px;
    font-size: 14px;
  }
  .outcome p {
    margin: 0;
  }
  .outcome ul {
    margin: 8px 0 0;
    padding-left: 20px;
    font-family: var(--mono);
    font-size: 13px;
  }
  .accepted {
    background: var(--ok-bg);
    color: var(--ok);
    border: 1px solid #bbf7d0;
  }
  .rejected,
  .error {
    background: var(--breach-bg);
    color: var(--breach);
    border: 1px solid #fecaca;
  }
  .after {
    padding: 0 22px 22px;
  }
</style>
