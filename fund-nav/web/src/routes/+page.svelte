<!-- Fund NAV starter: an ILLUSTRATIVE fund holding SPY, XLK and two
     Treasuries (recorded FinTekkers closes) plus cash. Every number comes
     from $lib/nav/nav.ts, computed in the browser from the server load's
     data, so the swing switch recomputes at once. Styling follows the other
     MockRepos pages (ft-theme tokens, cards, mono tables). -->
<script lang="ts">
  import NavChart from "$lib/nav/NavChart.svelte";
  import { runNav, type NavResult } from "$lib/nav/nav";
  import { dateLabel, money, pct, unitsFmt } from "$lib/nav/format";
  import type { FundPageData } from "$lib/nav/types";

  export let data: FundPageData;

  const f = data.fund;
  let swingOn = true;
  let result: NavResult | undefined;
  let error = "";
  $: {
    error = "";
    result = undefined;
    try {
      if (!data.errors.length) result = runNav(f, data.closes, data.orders, { swing: swingOn });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }
  $: rows = result?.rows ?? [];
  $: first = rows[0];
  $: last = rows[rows.length - 1];
  $: totalFees = rows.reduce((a, r) => a + Number(r.managementFee) + Number(r.adminFee), 0);
  const typeLabel = { subscription: "Subscription", redemption: "Redemption" };
</script>

<svelte:head>
  <title>Fund NAV · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="nav-title">
  <h2 id="nav-title" class="section-title">Fund NAV</h2>
  <p>
    <strong>{f.name}</strong> is an <strong>illustrative</strong> fund: the holdings, cash, units,
    fees and investor orders are made up. The closes are FinTekkers' recorded prices for
    {f.holdings.map((h) => h.id).join(", ")}. Each day's NAV is assets at market + accrued income
    + cash − accrued expenses; orders deal at the next NAV per share struck after they arrive
    (forward pricing, cut-off {f.dealing.cutoff} New York time).
  </p>
  <div class="controls">
    <label class="check">
      <input type="checkbox" bind:checked={swingOn} data-testid="swing-toggle" />
      Swing pricing: move the dealing price {pct(Number(f.swing.factor)).replace("+", "")} when net flow is over
      {pct(Number(f.swing.threshold), 0).replace("+", "")} of NAV
    </label>
  </div>
  {#if first && last}
    <p class="summary" data-testid="nav-summary">
      NAV {money(last.navAfterDealing)} on {dateLabel(last.date)} · {unitsFmt(last.unitsAfter)} units ·
      NAV/share {last.navPerShare} ({pct(Number(last.navPerShare) / Number(first.navPerShare) - 1)} since {dateLabel(first.date)})
    </p>
    <p class="status">
      Fees accrued {money(totalFees)} (management {pct(Number(f.fees.managementRate)).replace("+", "")} a year, admin
      {money(f.fees.adminFeeAnnual)} a year, both ACT/365) · paid at each month end
    </p>
  {/if}
  {#if error}<p class="status">Cannot compute the NAV: {error}</p>{/if}
  {#each data.errors as e}<p class="status">Unavailable: {e}</p>{/each}
</article>

{#if result && rows.length}
  <section class="card block" aria-labelledby="chart-title">
    <h3 id="chart-title" class="panel-title">NAV per share</h3>
    <NavChart {rows} />
  </section>

  <section class="card block" aria-labelledby="activity-title">
    <h3 id="activity-title" class="panel-title">Capital activity (synthetic orders)</h3>
    <div class="table-wrap">
      <table data-testid="activity-table">
        <thead>
          <tr>
            <th>Order</th><th>Investor</th><th>Type</th><th>Received</th><th>Dealt</th>
            <th class="num">Price</th><th class="num">Units</th><th class="num">Cash</th>
          </tr>
        </thead>
        <tbody>
          {#each result.deals as d (d.orderId)}
            <tr>
              <td>{d.orderId}</td>
              <td>{d.investor}</td>
              <td>{typeLabel[d.type]}</td>
              <td>{d.receivedAt.replace("T", " ")}</td>
              <td>{d.dealingDate}{d.late ? " *" : ""}</td>
              <td class="num">{d.price}</td>
              <td class="num">{unitsFmt(d.units)}</td>
              <td class="num">{money(d.cash)}</td>
            </tr>
          {/each}
          {#each result.pending as p (p.orderId)}
            <tr class="muted"><td>{p.orderId}</td><td colspan="3">received {p.receivedAt}</td><td colspan="4">pending: no NAV date yet</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        * Received at or after the cut-off, or on a day with no NAV, so it deals at the next NAV
        date. Subscriptions buy amount ÷ price units (3 dp); redemptions pay units × price.
        {#if swingOn}On a swung day every order that day deals at the swung price; the difference
          stays in the fund for the remaining investors.{/if}
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="breakdown-title">
    <h3 id="breakdown-title" class="panel-title">Daily NAV breakdown</h3>
    <div class="table-wrap">
      <table data-testid="breakdown-table">
        <thead>
          <tr>
            <th>Date</th>
            <th class="num">Equities</th>
            <th class="num">Treasuries</th>
            <th class="num">Accrued income</th>
            <th class="num">Cash</th>
            <th class="num">Accrued expenses</th>
            <th class="num">NAV</th>
            <th class="num">Units</th>
            <th class="num">NAV/share</th>
            <th class="num">Dealing price</th>
            <th class="num">Net flow</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.date)}
            <tr class:deal={r.subscriptions !== "0.00" || r.redemptions !== "0.00"}>
              <td>{r.date}{r.holdings.some((h) => h.carried) ? " †" : ""}{r.couponsReceived !== "0.00" ? " ‡" : ""}{r.expensesPaid !== "0.00" ? " §" : ""}</td>
              <td class="num">{money(r.equities)}</td>
              <td class="num">{money(r.treasuries)}</td>
              <td class="num">{money(r.accruedIncome)}</td>
              <td class="num">{money(r.cash)}</td>
              <td class="num">{money(r.accruedExpenses)}</td>
              <td class="num">{money(r.nav)}</td>
              <td class="num">{unitsFmt(r.unitsBefore)}</td>
              <td class="num">{r.navPerShare}</td>
              <td class="num" class:swung={r.swung}>{r.dealingPrice}{r.swung ? (r.swung === "up" ? " ↑" : " ↓") : ""}</td>
              <td class="num">{r.subscriptions !== "0.00" || r.redemptions !== "0.00" ? money(Number(r.subscriptions) - Number(r.redemptions)) : ""}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Cash and units are at the valuation point, before that day's dealing. Treasuries are clean
        FedInvest prices × face / 100; accrued income is their coupon interest (ACT/ACT).
        † a Treasury price carried from the previous day (bond market closed).
        ‡ coupon received into cash. § accrued expenses paid from cash after the NAV.
        ↑/↓ swung dealing price. Equity closes are taken as recorded (they appear
        dividend-adjusted), so no dividends are booked.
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
    align-items: flex-end;
    gap: 12px 16px;
  }
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
    font-weight: 500;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .narrative .status {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
    overflow-wrap: anywhere;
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
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 15px;
    color: var(--ink);
  }
  tr.deal td {
    background: #f8fafc;
  }
  td.swung {
    color: #c2410c;
    font-weight: 500;
  }
  tr.muted td {
    color: var(--muted);
  }
</style>
