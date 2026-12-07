<!-- Treasury FRN coupons starter: pick an FRN and an as-of date; the page
     shows the current period's daily index and accruals, the past coupons
     and the projected next coupon (current index held flat). Every number
     comes from frnView ($lib/frn/coupons.ts), recomputed in the browser.
     The server load (+page.server.ts) brings the recorded FRNs and 13-week
     bill auction rates. Styling follows the other MockRepos pages. -->
<script lang="ts">
  import { frnView, moneyMarketYield, type FrnView } from "$lib/frn/coupons";
  import { bp, dateLabel, pct, per100, usd } from "$lib/frn/format";
  import type { FrnPageData } from "$lib/frn/types";

  export let data: FrnPageData;

  // Default: 91282CNQ0, whose 31 Oct 2026 coupon the tests check by hand.
  let cusip = (data.frns.find((f) => f.cusip === "91282CNQ0") ?? data.frns[0])?.cusip ?? "";
  let asOf = data.latestFixing ?? "";
  let face = 1_000_000;

  type Result = { ok: true; v: FrnView } | { ok: false; error: string };
  function run(c: string, d: string): Result {
    const frn = data.frns.find((f) => f.cusip === c);
    if (!frn) return { ok: false, error: "No FRN was loaded." };
    if (!d) return { ok: false, error: "Pick an as-of date." };
    try {
      return { ok: true, v: frnView(frn, data.fixings, d) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  $: result = run(cusip, asOf);
  $: latest = data.fixings[data.fixings.length - 1];
  $: amount = (perUnit: number) => perUnit * (Number(face) || 0);
</script>

<svelte:head>
  <title>Treasury FRN coupons · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="frn-title">
  <h2 id="frn-title" class="section-title">Treasury FRN coupons</h2>
  <p>
    US Treasury floating rate notes pay quarterly interest that accrues daily at the
    13-week bill auction high rate (as a money market yield) plus a fixed spread, over
    360. Securities and auction rates are FinTekkers' recorded data; the projected
    coupon holds the latest index flat.
  </p>

  <div class="controls">
    <label class="field">
      <span>FRN</span>
      <select bind:value={cusip} data-testid="frn">
        {#each data.frns as f}
          <option value={f.cusip}>{f.cusip} · matures {dateLabel(f.maturityDate)} · +{bp(f.spread)}</option>
        {/each}
      </select>
    </label>
    <label class="field">
      <span>As of</span>
      <input type="date" bind:value={asOf} data-testid="as-of" />
    </label>
    <label class="field">
      <span>Face (USD)</span>
      <input type="number" min="0" step="1000" bind:value={face} data-testid="face" />
    </label>
  </div>

  {#if !result.ok}
    <p class="status">{result.error}</p>
  {:else}
    {@const v = result.v}
    <p class="status">
      Dated {dateLabel(v.frn.datedDate)} · issued {dateLabel(v.frn.issueDate)} · matures
      {dateLabel(v.frn.maturityDate)} · spread {pct(v.frn.spread, 3)} ({bp(v.frn.spread)})
      {#if latest}
        · latest auction {dateLabel(latest.date)}: high rate {pct(latest.discountRate, 3)} →
        index {pct(moneyMarketYield(latest.discountRate))}
      {/if}
    </p>
    {#if v.current}
      <p class="summary" data-testid="projected">
        Next coupon {dateLabel(v.current.end)}: {per100(v.current.perUnit)} per $100
        (USD {usd(amount(v.current.perUnit))} on {usd(Number(face) || 0)})
        {v.current.projected ? "· projected" : ""}
      </p>
    {:else}
      <p class="status">No accrual period contains {dateLabel(asOf)}.</p>
    {/if}
  {/if}
  {#each data.errors as e}<p class="status">Unavailable: {e}</p>{/each}
</article>

{#if result.ok && result.v.current}
  {@const c = result.v.current}
  <section class="card block" aria-labelledby="daily-title">
    <h3 id="daily-title" class="panel-title">
      Current period: {dateLabel(c.start)} → {dateLabel(c.end)} ({c.days} days)
    </h3>
    <p class="status">
      Accrued through {dateLabel(result.v.asOf)}: {per100(c.accruedThroughAsOf)} per $100 ·
      index known through {dateLabel(result.v.knownThrough)}, held flat after · average
      rate {pct(c.averageRate, 4)}
    </p>
    <div class="table-wrap">
      <table data-testid="daily-table">
        <thead>
          <tr>
            <th>Day</th>
            <th>Auction</th>
            <th class="num">High rate</th>
            <th class="num">Index (MMY)</th>
            <th class="num">Index + spread</th>
            <th class="num">Daily accrual</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {#each c.rows as r (r.date)}
            <tr class:projected={r.projected} class:asof={r.date === result.v.asOf}>
              <td>{dateLabel(r.date, true)}</td>
              <td>{dateLabel(r.auction.date)}</td>
              <td class="num">{pct(r.auction.discountRate, 3)}</td>
              <td class="num">{pct(r.index)}</td>
              <td class="num">{pct(r.rate)}</td>
              <td class="num">{r.accrual.toFixed(9)}</td>
              <td>{[r.lockout ? "lockout" : "", r.projected ? "projected" : ""].filter(Boolean).join(", ")}</td>
            </tr>
          {/each}
          <tr class="total">
            <td colspan="5">Sum (per 1 of face) · per $100</td>
            <td class="num">{c.perUnit.toFixed(9)}</td>
            <td>{per100(c.perUnit)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
{/if}

{#if result.ok}
  <section class="card block" aria-labelledby="past-title">
    <h3 id="past-title" class="panel-title">Past coupons</h3>
    {#if result.v.past.length}
      <div class="table-wrap">
        <table data-testid="past-table">
          <thead>
            <tr>
              <th>Paid</th>
              <th>Accrual from</th>
              <th class="num">Days</th>
              <th class="num">Average rate</th>
              <th class="num">Per $100</th>
              <th class="num">On face</th>
            </tr>
          </thead>
          <tbody>
            {#each result.v.past as p (p.end)}
              <tr>
                <td>{dateLabel(p.end)}</td>
                <td>{dateLabel(p.start)}</td>
                <td class="num">{p.days}</td>
                <td class="num">{pct(p.averageRate, 4)}</td>
                <td class="num">{per100(p.perUnit)}</td>
                <td class="num">{usd(amount(p.perUnit))}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p class="status">No coupon paid on or before {dateLabel(result.v.asOf)}.</p>
    {/if}
    {#each result.v.skipped as s}
      <p class="status">{dateLabel(s.end)}: no recorded auction that far back.</p>
    {/each}
    <div class="note">
      <p>
        Index = 360·d / (360 − 91·d) for high discount rate d, from the day after each
        auction, rounded to 9 decimals. Daily accrual = max(0, index + spread) / 360, rounded to
        9 decimals. Lockout: the last two business days before a payment date reuse the index of
        the day before. Coupon = sum of daily accruals × face. Payment dates are not adjusted
        for weekends here.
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
  .field {
    display: inline-flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: var(--muted);
    max-width: 100%;
  }
  select,
  input {
    padding: 7px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    max-width: 100%;
  }
  input[type="number"] {
    width: 140px;
  }
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(15px, 2.6vw, 18px);
    font-weight: 500;
    color: var(--ink);
    max-width: none;
    overflow-wrap: anywhere;
  }
  .narrative .status,
  .status {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
    max-width: none;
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
    max-height: 640px;
    overflow-y: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--mono);
    font-size: 14px;
  }
  th,
  td {
    padding: 6px 10px;
    border-bottom: 1px solid var(--line);
    text-align: left;
    white-space: nowrap;
  }
  th {
    position: sticky;
    top: 0;
    background: #ffffff;
    font-family: var(--sans);
    font-weight: 600;
    color: var(--muted);
  }
  .num {
    text-align: right;
  }
  tr.projected td {
    color: var(--muted);
    font-style: italic;
  }
  tr.asof td {
    background: #eef3ff;
    font-weight: 600;
  }
  tr.total td {
    font-weight: 600;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
