<!-- Trade entry: security lookup, side, quantity, price, trade and settle
     dates. The settle date fills in with the product's regular-way date
     (Treasuries and equities T+1, FX T+2, US business days) until edited.
     Posts to the route's "book" action, which validates the trade and
     books it with Transaction.CreateOrUpdate; shows field errors, the
     ledger's refusal, or the booked trade. -->
<script lang="ts">
  import type { UniverseSecurity } from "$lib/blotter/trade";
  import { defaultSettleDate, kindOf, PRICE_TOLERANCE, SETTLEMENT_LAG } from "$lib/blotter/trade";
  import type { BookResult, PortfolioView } from "$lib/server/blotter-page";
  import { qty, quantityUnit, usd } from "$lib/blotter/format";

  export let universe: UniverseSecurity[];
  export let portfolios: PortfolioView[];
  export let today: string;
  export let result: BookResult | null = null;

  const failed = result && !result.booked ? result.values : null;
  let portfolioId = failed?.portfolioId || portfolios[0]?.id || "";
  let identifier = failed?.identifier ?? "";
  let side = failed?.side || "BUY";
  let quantity = failed?.quantity ?? "";
  let price = failed?.price ?? "";
  let tradeDate = failed?.tradeDate || today;
  let settleDate = failed?.settleDate ?? "";
  let settleTouched = Boolean(failed?.settleDate);

  $: errors = result?.errors ?? {};
  $: security = universe.find((u) => u.identifier.toUpperCase() === identifier.trim().toUpperCase());
  $: kind = security ? kindOf(security.productType) : null;
  $: suggested = security ? defaultSettleDate(tradeDate, security.productType) ?? "" : "";
  $: if (!settleTouched) settleDate = suggested;

  function onSettleInput(e: Event) {
    settleTouched = (e.target as HTMLInputElement).value !== "";
  }
</script>

<section class="card" aria-labelledby="entry-title">
  <div class="card-top">
    <h2 id="entry-title">New trade</h2>
    <span class="note">Price must be within ±{PRICE_TOLERANCE * 100}% of the last recorded price</span>
  </div>
  <form method="POST" action="?/book" novalidate>
    {#if portfolios.length > 1}
      <label>
        <span>Portfolio</span>
        <select name="portfolioId" bind:value={portfolioId}>
          {#each portfolios as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
        </select>
      </label>
    {:else}
      <input type="hidden" name="portfolioId" value={portfolioId} />
    {/if}
    <label class="wide">
      <span>Security</span>
      <input
        name="identifier"
        list="universe-list"
        autocomplete="off"
        placeholder="CUSIP or ticker"
        bind:value={identifier}
        aria-invalid={errors.identifier ? "true" : undefined}
        aria-describedby={errors.identifier ? "err-identifier" : undefined}
      />
      <datalist id="universe-list">
        {#each universe as u (u.securityId)}<option value={u.identifier}>{u.label}</option>{/each}
      </datalist>
      {#if errors.identifier}<em id="err-identifier" class="field-error">{errors.identifier}</em>
      {:else if security}<em class="hint">{security.label}</em>{/if}
    </label>
    <label>
      <span>Side</span>
      <select name="side" bind:value={side} aria-invalid={errors.side ? "true" : undefined}>
        <option value="BUY">Buy</option>
        <option value="SELL">Sell</option>
      </select>
      {#if errors.side}<em class="field-error">{errors.side}</em>{/if}
    </label>
    <label>
      <span>Quantity</span>
      <input
        name="quantity"
        inputmode="decimal"
        autocomplete="off"
        bind:value={quantity}
        aria-invalid={errors.quantity ? "true" : undefined}
        aria-describedby={errors.quantity ? "err-quantity" : undefined}
      />
      {#if errors.quantity}<em id="err-quantity" class="field-error">{errors.quantity}</em>
      {:else if security}<em class="hint">{quantityUnit(security.productType)}</em>{/if}
    </label>
    <label>
      <span>Price</span>
      <input
        name="price"
        inputmode="decimal"
        autocomplete="off"
        placeholder={security?.lastPrice ?? ""}
        bind:value={price}
        aria-invalid={errors.price ? "true" : undefined}
        aria-describedby={errors.price ? "err-price" : undefined}
      />
      {#if errors.price}<em id="err-price" class="field-error">{errors.price}</em>
      {:else if security?.lastPrice}<em class="hint">last {security.lastPrice} ({security.lastPriceDate})</em>{/if}
    </label>
    <label>
      <span>Trade date</span>
      <input
        name="tradeDate"
        type="date"
        bind:value={tradeDate}
        aria-invalid={errors.tradeDate ? "true" : undefined}
      />
      {#if errors.tradeDate}<em class="field-error">{errors.tradeDate}</em>{/if}
    </label>
    <label>
      <span>Settle date</span>
      <input
        name="settleDate"
        type="date"
        bind:value={settleDate}
        on:input={onSettleInput}
        aria-invalid={errors.settleDate ? "true" : undefined}
        aria-describedby={errors.settleDate ? "err-settleDate" : undefined}
      />
      {#if errors.settleDate}<em id="err-settleDate" class="field-error">{errors.settleDate}</em>
      {:else if kind}<em class="hint">regular way T+{SETTLEMENT_LAG[kind]}</em>{/if}
    </label>
    <button type="submit">Book trade</button>
  </form>

  {#if result?.booked}
    {@const b = result.booked}
    <p class="outcome accepted" role="status">
      <strong>BOOKED</strong>
      {b.side} {qty(b.quantity)} {b.identifier} at {b.price}, trade {b.tradeDate}, settle {b.settleDate}{b.settleDefaulted
        ? " (default)"
        : ""}: {usd(b.notional)}.
    </p>
  {:else if result?.rejected}
    <p class="outcome rejected" role="alert">
      <strong>REJECTED by the ledger</strong> ({result.rejected.code}): {result.rejected.details}
    </p>
  {:else if result?.errors}
    <p class="outcome rejected" role="alert">Not booked: fix the fields marked above.</p>
  {/if}
</section>

<style>
  form {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 14px 16px;
    padding: 18px 22px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: var(--muted);
    max-width: 260px;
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
    width: 170px;
  }
  .wide input {
    width: 200px;
  }
  input[aria-invalid="true"],
  select[aria-invalid="true"] {
    border-color: var(--breach);
  }
  em {
    font-style: normal;
    font-size: 12px;
    line-height: 1.4;
  }
  .field-error {
    color: var(--breach);
  }
  .hint {
    font-family: var(--mono);
  }
  button {
    align-self: flex-start;
    margin-top: 22px;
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
  .accepted {
    background: var(--ok-bg);
    color: var(--ok);
    border: 1px solid #bbf7d0;
  }
  .rejected {
    background: var(--breach-bg);
    color: var(--breach);
    border: 1px solid #fecaca;
  }
</style>
