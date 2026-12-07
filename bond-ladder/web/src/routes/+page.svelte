<!-- Bond-ladder starter: build a Treasury ladder from recorded FedInvest
     prices: inputs, the rung table and the annual cash flow. Every number
     comes from buildLadder ($lib/ladder/ladder.ts), run in the browser on
     the server load's securities and prices. Styling follows yield-curve's
     page (ft-theme tokens, cards, mono toggles and tables). -->
<script lang="ts">
  import CashFlowChart from "../components/CashFlowChart.svelte";
  import { buildLadder, MAX_RUNGS, type Ladder, type Sizing } from "$lib/ladder/ladder";
  import { formatMoney } from "$lib/ladder/format";
  import { dateLabel, formatCoupon, formatPct, formatPrice } from "$lib/curve/format";
  import type { LadderPageData } from "$lib/curve/types";

  export let data: LadderPageData;

  const SIZINGS: { id: Sizing; label: string }[] = [
    { id: "equal-par", label: "Equal par" },
    { id: "equal-cash", label: "Equal annual cash flow" },
  ];
  const firstYear = Number(data.date.slice(0, 4));
  // "25 Nov 2026" → "25 Nov": the anniversary each rung aims for.
  const dayMonth = dateLabel(data.date).split(" ").slice(0, 2).join(" ");

  let amount = 100_000;
  let startYear = firstYear + 1;
  let rungs = 5;
  let sizing: Sizing = "equal-par";

  let built: { ladder?: Ladder; error?: string };
  $: built = (() => {
    if (data.error) return { error: data.error };
    try {
      return { ladder: buildLadder(data.securities, data.quotes, data.date, { amount, startYear, rungs, sizing }) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  })();
  $: ladder = built.ladder;
  $: rungYears = ladder ? ladder.years.filter((y) => y.year >= startYear) : [];
  $: avgCash = rungYears.length ? rungYears.reduce((s, y) => s + y.total, 0) / rungYears.length : NaN;
  $: totalPar = ladder ? ladder.rungs.reduce((s, r) => s + r.par, 0) : 0;
</script>

<svelte:head>
  <title>Treasury bond ladder · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="bl-title">
  <h2 id="bl-title" class="section-title">Treasury bond ladder</h2>
  <p>
    One Treasury maturing each year, bought at FinTekkers' recorded FedInvest closes on
    {dateLabel(data.date)}. Each rung is the note, bond or bill maturing closest to
    {dayMonth} in its year (highest yield on a tie). Size the rungs
    by equal face amount, or so every rung year pays the same total cash.
  </p>

  <form class="inputs" on:submit|preventDefault aria-label="Ladder inputs">
    <label class="field">Amount ($)<input type="number" min="100" step="1000" bind:value={amount} data-testid="amount" /></label>
    <label class="field">First rung year<input type="number" min={firstYear} max="2056" bind:value={startYear} data-testid="start-year" /></label>
    <label class="field">Rungs (years)<input type="number" min="1" max={MAX_RUNGS} bind:value={rungs} data-testid="rungs" /></label>
    <div class="group" role="group" aria-label="Rung sizing">
      {#each SIZINGS as s}
        <button type="button" class="toggle" aria-pressed={s.id === sizing} on:click={() => (sizing = s.id)}>{s.label}</button>
      {/each}
    </div>
  </form>

  {#if built.error}
    <p class="status" data-testid="bl-error">Unavailable: {built.error}</p>
  {:else if ladder}
    <p class="summary" data-testid="bl-summary">
      {ladder.rungs.length} rungs {ladder.rungs[0].year}–{ladder.rungs[ladder.rungs.length - 1].year} · cost
      {formatMoney(ladder.cost)} · ladder yield {formatPct(ladder.ladderYield)}
    </p>
  {/if}
</article>

{#if ladder}
  <section class="card block" aria-labelledby="rung-title">
    <h3 id="rung-title" class="panel-title">Rungs</h3>
    <dl class="stats">
      <div><dt>Cost</dt><dd>{formatMoney(ladder.cost)}</dd></div>
      <div><dt>Left over</dt><dd>{formatMoney(ladder.leftover)}</dd></div>
      <div><dt>Ladder yield (IRR)</dt><dd>{formatPct(ladder.ladderYield)}</dd></div>
      <div><dt>Avg cash per rung year</dt><dd>{formatMoney(avgCash)}</dd></div>
    </dl>
    <div class="table-wrap">
      <table data-testid="rung-table">
        <thead>
          <tr>
            <th>Year</th>
            <th>CUSIP</th>
            <th>Type</th>
            <th class="num">Coupon</th>
            <th>Maturity</th>
            <th class="num">Clean</th>
            <th class="num">Dirty</th>
            <th class="num">Yield</th>
            <th class="num">Face</th>
            <th class="num">Cost</th>
          </tr>
        </thead>
        <tbody>
          {#each ladder.rungs as r (r.year)}
            <tr>
              <td>{r.year}</td>
              <td>{r.security.cusip}</td>
              <td>{r.security.kind}</td>
              <td class="num">{formatCoupon(r.security.coupon)}</td>
              <td>{r.security.maturityDate}</td>
              <td class="num">{formatPrice(r.clean)}</td>
              <td class="num">{r.dirty.toFixed(6)}</td>
              <td class="num">{formatPct(r.ytm)}</td>
              <td class="num">{formatMoney(r.par)}</td>
              <td class="num">{formatMoney(r.cost)}</td>
            </tr>
          {/each}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="8">Total</td>
            <td class="num">{formatMoney(totalPar)}</td>
            <td class="num">{formatMoney(ladder.cost)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div class="note">
      <p>
        Face is bought in $100 multiples, rounded down; the rest is left over. Cost is face ×
        dirty price (clean + accrued), settling on {dateLabel(ladder.date)}. Yield: street
        convention for notes and bonds, bond-equivalent for bills. The ladder yield is the IRR
        of the cost and every coupon and principal, semiannually compounded.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="cash-title">
    <h3 id="cash-title" class="panel-title">Annual cash flow</h3>
    <CashFlowChart years={ladder.years} label="Ladder cash flow by calendar year, principal and coupons" />
    <div class="table-wrap">
      <table data-testid="year-table">
        <thead>
          <tr><th>Year</th><th class="num">Coupons</th><th class="num">Principal</th><th class="num">Total</th></tr>
        </thead>
        <tbody>
          {#each ladder.years as y (y.year)}
            <tr>
              <td>{y.year}</td>
              <td class="num">{formatMoney(y.coupons)}</td>
              <td class="num">{formatMoney(y.principal)}</td>
              <td class="num">{formatMoney(y.total)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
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
  .inputs {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px 16px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 14px;
    color: var(--muted);
  }
  .field input {
    width: 140px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    background: #ffffff;
  }
  .field input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -1px;
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 12px;
    margin: 0;
  }
  .stats div {
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  .stats dt {
    font-size: 13px;
    color: var(--muted);
  }
  .stats dd {
    margin: 4px 0 0;
    font-family: var(--mono);
    font-size: 18px;
    font-weight: 500;
  }
  tfoot td {
    font-weight: 600;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
