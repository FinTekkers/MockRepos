<!-- Collateral-margin starter: each counterparty's exposure against the
     Treasuries it has posted, valued at recorded FedInvest prices after an
     illustrative haircut schedule, with the margin call or return after
     threshold, minimum transfer amount and rounding, and the change between
     the two recorded dates. Every number comes from the server load
     ($lib/server/treasuries.ts -> $lib/margin/margin.ts). Styling follows
     the other MockRepos pages (ft-theme tokens, cards, mono toggles). -->
<script lang="ts">
  import { actionLabel, dateLabel, formatCoupon, formatDelta, formatHaircut, formatMoney } from "$lib/margin/format";
  import type { MarginPageData } from "$lib/margin/types";

  export let data: MarginPageData;

  let selected = 0;
  $: day = data.days[selected] ?? [];
  $: hasChange = data.changes.length > 0 && data.dates.length > 1;
  $: earlier = hasChange ? data.days[1] : [];
  $: later = hasChange ? data.days[0] : [];
  $: calls = day.filter((c) => c.call.action === "call");
  $: returns = day.filter((c) => c.call.action === "return");
  const sum = (xs: string[]) => xs.reduce((a, x) => a + Number(x), 0).toFixed(2);
  const kinds = ["bill", "note", "bond"] as const;
</script>

<svelte:head>
  <title>Collateral margin · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="cm-title">
  <h2 id="cm-title" class="section-title">Collateral and margin calls</h2>
  <p>
    Three counterparties have posted US Treasuries to us against what they owe us.
    Each pool is valued at FinTekkers' recorded FedInvest end-of-day prices, less a
    haircut by product type and remaining maturity, and compared with the exposure
    above the counterparty's threshold. A shortfall is a margin call, a surplus a
    return, each made only above the minimum transfer amount and rounded. The
    counterparties, exposures and haircuts are <strong>illustrative</strong>; the
    securities and prices are recorded.
  </p>

  <div class="controls">
    <div class="group" role="group" aria-label="Margin date">
      {#each data.dates as d, i}
        <button type="button" class="toggle" aria-pressed={i === selected} on:click={() => (selected = i)}
          >{dateLabel(d)}</button
        >
      {/each}
    </div>
  </div>

  {#if data.error}
    <p class="status">Unavailable: {data.error}</p>
  {:else if day.length}
    <p class="summary" data-testid="cm-summary">
      {dateLabel(data.dates[selected])}: {calls.length} call{calls.length === 1 ? "" : "s"}
      ({formatMoney(sum(calls.map((c) => c.call.amount)))}) · {returns.length} return{returns.length === 1 ? "" : "s"}
      ({formatMoney(sum(returns.map((c) => c.call.amount)))})
    </p>
  {/if}
</article>

{#if day.length}
  <section class="card block" aria-labelledby="sum-title">
    <h3 id="sum-title" class="panel-title">Exposure vs collateral, {dateLabel(data.dates[selected])}</h3>
    <div class="table-wrap">
      <table data-testid="summary-table">
        <thead>
          <tr>
            <th>Counterparty</th>
            <th class="num">Exposure</th>
            <th class="num">Threshold</th>
            <th class="num">Required</th>
            <th class="num">Market value</th>
            <th class="num">After haircut</th>
            <th class="num">Excess / (deficit)</th>
            <th class="num">Call / return</th>
          </tr>
        </thead>
        <tbody>
          {#each day as c (c.id)}
            <tr>
              <td>{c.name}</td>
              <td class="num">{formatMoney(c.call.exposure)}</td>
              <td class="num">{formatMoney(c.call.threshold)}</td>
              <td class="num">{formatMoney(c.call.required)}</td>
              <td class="num">{formatMoney(c.marketValue)}</td>
              <td class="num">{formatMoney(c.call.collateralValue)}</td>
              <td class="num">{formatMoney(c.call.excess)}</td>
              <td class="num {c.call.action}" title={c.call.note ?? ""}
                >{actionLabel(c.call.action, c.call.amount)}{c.call.note ? " (< MTA)" : ""}</td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Required = max(exposure − threshold, 0). Excess = collateral value after haircuts −
        required. A deficit is called from the counterparty (rounded up), an excess returned to
        it (rounded down), only when at least the minimum transfer amount (MTA).
      </p>
    </div>
  </section>

  {#if hasChange}
    <section class="card block" aria-labelledby="chg-title">
      <h3 id="chg-title" class="panel-title">
        Change from {dateLabel(data.dates[1])} to {dateLabel(data.dates[0])}
      </h3>
      <div class="table-wrap">
        <table data-testid="change-table">
          <thead>
            <tr>
              <th>Counterparty</th>
              <th class="num">Δ exposure</th>
              <th class="num">Δ market value</th>
              <th class="num">Δ after haircut</th>
              <th class="num">Δ excess</th>
              <th class="num">{dateLabel(data.dates[1])}</th>
              <th class="num">{dateLabel(data.dates[0])}</th>
            </tr>
          </thead>
          <tbody>
            {#each data.changes as ch, k (ch.id)}
              <tr>
                <td>{later[k].name}</td>
                <td class="num">{formatDelta(ch.exposure)}</td>
                <td class="num">{formatDelta(ch.marketValue)}</td>
                <td class="num">{formatDelta(ch.collateralValue)}</td>
                <td class="num">{formatDelta(ch.excess)}</td>
                <td class="num {earlier[k].call.action}">{actionLabel(earlier[k].call.action, earlier[k].call.amount)}</td>
                <td class="num {later[k].call.action}">{actionLabel(later[k].call.action, later[k].call.amount)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div class="note">
        <p>
          Treasury prices rose over the week, lifting every pool's value. The pools are the
          same on both dates: a call made on {dateLabel(data.dates[1])} is not carried into
          {dateLabel(data.dates[0])}.
        </p>
      </div>
    </section>
  {/if}

  {#each day as c (c.id)}
    <section class="card block" aria-labelledby="pos-{c.id}">
      <h3 id="pos-{c.id}" class="panel-title">{c.name}: posted Treasuries, {dateLabel(c.date)}</h3>
      <div class="table-wrap">
        <table data-testid="positions-{c.id}">
          <thead>
            <tr>
              <th>CUSIP</th>
              <th>Type</th>
              <th class="num">Coupon</th>
              <th>Maturity</th>
              <th class="num">Face</th>
              <th class="num">Clean</th>
              <th class="num">Accrued</th>
              <th class="num">Market value</th>
              <th>Bucket</th>
              <th class="num">Haircut</th>
              <th class="num">After haircut</th>
            </tr>
          </thead>
          <tbody>
            {#each c.positions as p (p.cusip)}
              <tr>
                <td>{p.cusip}</td>
                <td>{p.kind}</td>
                <td class="num">{formatCoupon(p.coupon)}</td>
                <td>{p.maturityDate}</td>
                <td class="num">{formatMoney(p.face)}</td>
                <td class="num">{p.clean}</td>
                <td class="num">{p.accrued}</td>
                <td class="num">{formatMoney(p.marketValue)}</td>
                <td>{p.bucket}</td>
                <td class="num">{formatHaircut(p.haircut)}</td>
                <td class="num">{formatMoney(p.value)}</td>
              </tr>
            {/each}
            <tr class="total">
              <td colspan="7">Total</td>
              <td class="num">{formatMoney(c.marketValue)}</td>
              <td colspan="2"></td>
              <td class="num">{formatMoney(c.call.collateralValue)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="status">
        Threshold {formatMoney(c.call.threshold)} · minimum transfer {formatMoney(c.minimumTransfer)} · rounding
        {formatMoney(c.rounding)} · {actionLabel(c.call.action, c.call.amount)}
      </p>
      {#if c.missing.length}
        <p class="status">No price on {dateLabel(c.date)} for {c.missing.join(", ")} (valued at 0).</p>
      {/if}
    </section>
  {/each}

  <section class="card block" aria-labelledby="hc-title">
    <h3 id="hc-title" class="panel-title">Haircut schedule (illustrative)</h3>
    <div class="table-wrap">
      <table data-testid="haircut-table">
        <thead>
          <tr>
            <th>Type</th>
            <th>Remaining maturity</th>
            <th class="num">Haircut</th>
          </tr>
        </thead>
        <tbody>
          {#each kinds as k}
            {#each data.haircuts[k] as b, i}
              <tr>
                <td>{k}</td>
                <td>{i === 0 ? 0 : data.haircuts[k][i - 1].maxYears}–{b.maxYears} years</td>
                <td class="num">{formatHaircut(b.haircut)}</td>
              </tr>
            {/each}
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Market value = (clean + accrued) / 100 × face, accrued actual/actual. Remaining maturity
        is actual days / 365 from the margin date. Clean prices are FedInvest end-of-day closes.
      </p>
    </div>
  </section>
{/if}

<style>
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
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
    gap: 14px;
  }
  .narrative p {
    margin: 0;
    max-width: 72ch;
    font-size: 17px;
    line-height: 1.65;
    color: #33404f;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px 16px;
  }
  .group {
    display: inline-flex;
    flex-wrap: wrap;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .toggle {
    min-width: 48px;
    padding: 8px 12px;
    border: 0;
    border-right: 1px solid var(--line);
    background: #f0f2f5;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    cursor: pointer;
  }
  .toggle:last-child {
    border-right: 0;
  }
  .toggle[aria-pressed="true"] {
    background: #ffffff;
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    color: var(--muted);
  }
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
    font-weight: 500;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .status {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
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
    padding: 8px 10px;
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
  td.call {
    color: #b42318;
    font-weight: 600;
  }
  td.return {
    color: #1d4ed8;
    font-weight: 600;
  }
  tr.total td {
    font-weight: 600;
    border-top: 2px solid var(--line);
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
