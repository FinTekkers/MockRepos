<!-- The order book page: depth ladder, order entry, your orders and the
     trade tape for the SYNTHETIC demo ticker DEMO. Forms post to the actions
     in ./+page.server.ts and work without JS; use:enhance refreshes the
     data without a full reload. -->
<script lang="ts">
  import { enhance } from "$app/forms";
  import { formatPrice } from "$lib/engine/price";
  import type { DemoView } from "$lib/server/demo";

  export let data: DemoView;
  export let form: {
    message?: string;
    error?: string;
    values?: { side: string; type: string; price: string; qty: string };
  } | null = null;

  let type = form?.values?.type ?? "limit";

  $: asksTopDown = [...data.depth.asks].reverse();
  $: maxQty = Math.max(1, ...data.depth.bids.map((l) => l.qty), ...data.depth.asks.map((l) => l.qty));
  $: width = (qty: number) => `${Math.round((qty / maxQty) * 100)}%`;
  $: open = data.yourOrders.filter((o) => o.status === "open");
  $: done = data.yourOrders.filter((o) => o.status !== "open").slice(0, 8);
</script>

<svelte:head>
  <title>Order book · {data.ticker} (synthetic) · Fintekkers starter</title>
</svelte:head>

<section class="card narrative">
  <p class="eyebrow">Starter · matching engine</p>
  <h1 class="section-title">{data.ticker} limit order book</h1>
  <p class="synthetic" role="note"><strong>Synthetic data.</strong> {data.label}</p>
  <p class="summary">
    {#if data.bbo.bid}{data.bbo.bid.qty.toLocaleString("en-US")} × {formatPrice(data.bbo.bid.price)}{:else}no bid{/if}
    <span class="sep">/</span>
    {#if data.bbo.ask}{formatPrice(data.bbo.ask.price)} × {data.bbo.ask.qty.toLocaleString("en-US")}{:else}no offer{/if}
    {#if data.bbo.spread !== null}<span class="muted"> · spread {formatPrice(data.bbo.spread)} · mid {formatPrice(data.bbo.mid ?? 0)}</span>{/if}
  </p>
  <p class="status">
    Price-time priority; trades print at the resting order's price. Stream: {data.cursor} of
    {data.total} synthetic commands replayed, {data.tradeCount} trades.
  </p>
  {#if form?.message}<p class="flash" role="status">{form.message}</p>{/if}
  {#if form?.error}<p class="flash error" role="alert">{form.error}</p>{/if}
  <div class="controls">
    <form method="POST" action="?/step" use:enhance>
      <input type="hidden" name="n" value="25" />
      <button class="button" disabled={data.cursor >= data.total}>Replay next 25 synthetic orders</button>
    </form>
    <form method="POST" action="?/reset" use:enhance>
      <button class="button secondary">Reset</button>
    </form>
  </div>
</section>

<div class="grid">
  <section class="card block" aria-labelledby="ladder-title">
    <h2 id="ladder-title" class="panel-title">Depth ladder (up to 10 levels a side)</h2>
    <div class="table-wrap">
    <table class="ladder">
      <thead>
        <tr><th class="num">Orders</th><th class="num">Bid size</th><th class="num">Price</th><th>Ask size</th><th class="num">Orders</th></tr>
      </thead>
      <tbody>
        {#each asksTopDown as l (l.price)}
          <tr class="ask">
            <td></td><td></td>
            <td class="num price">{formatPrice(l.price)}</td>
            <td class="bar"><span style:width={width(l.qty)}></span><b>{l.qty.toLocaleString("en-US")}</b></td>
            <td class="num muted">{l.orders}</td>
          </tr>
        {/each}
        <tr class="spread"><td colspan="5">{data.bbo.spread === null ? "one side empty" : `spread ${formatPrice(data.bbo.spread)}`}</td></tr>
        {#each data.depth.bids as l (l.price)}
          <tr class="bid">
            <td class="num muted">{l.orders}</td>
            <td class="bar left"><span style:width={width(l.qty)}></span><b>{l.qty.toLocaleString("en-US")}</b></td>
            <td class="num price">{formatPrice(l.price)}</td>
            <td></td><td></td>
          </tr>
        {/each}
      </tbody>
    </table>
    </div>
  </section>

  <div class="column">
    <section class="card block" aria-labelledby="entry-title">
      <h2 id="entry-title" class="panel-title">Order entry</h2>
      <form method="POST" action="?/place" class="entry" use:enhance={() => async ({ update }) => update({ reset: false })}>
        <label class="field">Side
          <select name="side">
            <option value="buy" selected={form?.values?.side !== "sell"}>Buy</option>
            <option value="sell" selected={form?.values?.side === "sell"}>Sell</option>
          </select>
        </label>
        <label class="field">Type
          <select name="type" bind:value={type}>
            <option value="limit">Limit</option>
            <option value="market">Market</option>
          </select>
        </label>
        <label class="field">Limit price ($)
          <input name="price" inputmode="decimal" placeholder="100.05" disabled={type === "market"}
            value={form?.values?.price ?? ""} />
        </label>
        <label class="field">Quantity
          <input name="qty" inputmode="numeric" placeholder="100" value={form?.values?.qty ?? "100"} />
        </label>
        <button class="button">Send order</button>
      </form>
    </section>

    <section class="card block" aria-labelledby="yours-title">
      <h2 id="yours-title" class="panel-title">Your orders</h2>
      {#if data.yourOrders.length === 0}
        <p class="status">None yet. Orders you send are tagged "you" (ids U1, U2, …).</p>
      {:else}
        <div class="table-wrap">
          <table>
            <thead><tr><th>Id</th><th>Side</th><th class="num">Price</th><th class="num">Filled</th><th class="num">Open</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {#each [...open, ...done] as o (o.id)}
                <tr>
                  <td>{o.id}</td>
                  <td class={o.side}>{o.side}</td>
                  <td class="num">{o.price === undefined ? "MKT" : formatPrice(o.price)}</td>
                  <td class="num">{o.filled}</td>
                  <td class="num">{o.open}</td>
                  <td>{o.status}</td>
                  <td>
                    {#if o.status === "open"}
                      <form method="POST" action="?/cancel" use:enhance>
                        <input type="hidden" name="id" value={o.id} />
                        <button class="link">Cancel</button>
                      </form>
                    {/if}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>

    <section class="card block" aria-labelledby="tape-title">
      <h2 id="tape-title" class="panel-title">Trade tape (latest {data.tape.length})</h2>
      <div class="table-wrap">
        <table>
          <thead><tr><th class="num">#</th><th class="num">Price</th><th class="num">Qty</th><th>Aggressor</th><th>Buy / sell</th></tr></thead>
          <tbody>
            {#each data.tape as t (t.tradeId)}
              <tr>
                <td class="num muted">{t.tradeId}</td>
                <td class="num">{formatPrice(t.price)}</td>
                <td class="num">{t.qty.toLocaleString("en-US")}</td>
                <td class={t.aggressor}>{t.aggressor}</td>
                <td class="muted">{t.buyOrderId} / {t.sellOrderId}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  </div>

</div>

<style>
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .eyebrow {
    margin: 0;
    font-family: var(--mono);
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent);
  }
  .section-title {
    margin: 0;
    font-weight: 700;
    font-size: clamp(24px, 2.6vw, 30px);
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
  }
  .narrative {
    padding: clamp(24px, 4vw, 40px);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .narrative p {
    margin: 0;
    max-width: 80ch;
    line-height: 1.6;
    color: #33404f;
  }
  .synthetic {
    padding: 8px 12px;
    border-left: 3px solid #b45309;
    background: #fff7ed;
    font-size: 14px;
  }
  .summary {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
    font-weight: 500;
    color: var(--ink) !important;
  }
  .sep {
    margin: 0 6px;
    color: var(--muted);
  }
  .status,
  .muted {
    font-family: var(--mono);
    font-size: 14px;
    color: var(--muted);
  }
  .flash {
    font-family: var(--mono);
    font-size: 14px;
    padding: 8px 12px;
    border-radius: 8px;
    background: #eef3ff;
  }
  .flash.error {
    background: #fdecec;
    color: #9b1c1c;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(440px, 100%), 1fr));
    gap: 20px;
    align-items: start;
  }
  .column {
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
  }
  .block {
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--mono);
    font-size: 14px;
  }
  th,
  td {
    padding: 6px 8px;
    border-bottom: 1px solid var(--line);
    text-align: left;
    white-space: nowrap;
  }
  th {
    font-family: var(--sans);
    font-weight: 600;
    color: var(--muted);
  }
  .num {
    text-align: right;
  }
  .ladder td.price {
    text-align: center;
    font-weight: 600;
  }
  .ladder tr.ask td.price,
  .sell {
    color: #b42318;
  }
  .ladder tr.bid td.price,
  .buy {
    color: #067647;
  }
  .bar {
    position: relative;
    min-width: 90px;
  }
  .bar span {
    position: absolute;
    top: 4px;
    bottom: 4px;
    left: 0;
    background: #fde2e1;
    border-radius: 3px;
  }
  .bar.left {
    text-align: right;
  }
  .bar.left span {
    left: auto;
    right: 0;
    background: #dcfae6;
  }
  .bar b {
    position: relative;
    font-weight: 500;
  }
  tr.spread td {
    text-align: center;
    font-size: 12px;
    color: var(--muted);
    background: #f8f9fb;
  }
  .entry {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px;
  }
  .field {
    display: inline-flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: var(--muted);
  }
  select,
  input {
    width: 120px;
    padding: 7px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
  }
  input:disabled {
    background: #f0f2f5;
  }
  .button {
    padding: 8px 14px;
    border: 1px solid var(--accent);
    border-radius: 8px;
    background: var(--accent);
    color: #ffffff;
    font-family: var(--sans);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }
  .button:hover {
    background: var(--accent-hover);
  }
  .button.secondary {
    background: #ffffff;
    color: var(--accent);
  }
  .button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .link {
    border: 0;
    background: none;
    padding: 0;
    color: var(--accent);
    font-family: var(--mono);
    font-size: 14px;
    cursor: pointer;
    text-decoration: underline;
  }
</style>
