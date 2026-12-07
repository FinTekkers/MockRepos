<!-- The monthly table: what matures, the cap (editable, in $B), the runoff,
     what is reinvested and the holdings at the month's end. "Show" opens
     the securities maturing that month. -->
<script lang="ts">
  import type { MaturityMonth, RunoffRow } from "$lib/runoff/runoff";
  import { fromBillions, monthLabel, toBillions, typeLabel, usd } from "$lib/runoff/format";

  export let rows: RunoffRow[];
  export let maturities: MaturityMonth[];
  /** One cap per month, in dollars; edited in place. */
  export let caps: number[];

  let open: string | null = null;

  function setCap(i: number, value: string) {
    const v = fromBillions(value);
    if (v >= 0) caps = caps.map((c, j) => (j === i ? v : c));
  }
</script>

<section class="card" aria-labelledby="table-title">
  <div class="card-top">
    <h2 id="table-title">Month by month</h2>
    <span class="note">caps in $B a month · edit any month</span>
  </div>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th>Month</th><th class="num">Maturing bills</th><th class="num">Maturing coupons</th><th class="num">Cap ($B)</th
          ><th class="num">Runoff</th><th class="num">Reinvested</th><th class="num">Holdings</th><th>Securities</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as r, i}
          <tr class:binding={r.maturing.total > r.cap} data-month={r.month}>
            <td>{monthLabel(r.month)}</td>
            <td class="num">{usd(r.maturing.bills)}</td>
            <td class="num">{usd(r.maturing.coupons)}</td>
            <td class="num">
              <input
                type="number"
                min="0"
                step="0.5"
                aria-label="Cap for {monthLabel(r.month)}, $B"
                value={toBillions(caps[i])}
                on:change={(e) => setCap(i, e.currentTarget.value)}
              />
            </td>
            <td class="num">{usd(r.runoff.total)}</td>
            <td class="num">{usd(r.reinvested.total)}</td>
            <td class="num">{usd(r.holdings.total)}</td>
            <td>
              <button type="button" on:click={() => (open = open === r.month ? null : r.month)} aria-expanded={open === r.month}>
                {open === r.month ? "Hide" : "Show"} {maturities[i].securities.length}
              </button>
            </td>
          </tr>
          {#if open === r.month}
            <tr class="detail">
              <td colspan="8">
                <table>
                  <thead><tr><th>Maturity</th><th>CUSIP</th><th>Type</th><th class="num">Coupon</th><th class="num">Face</th></tr></thead>
                  <tbody>
                    {#each maturities[i].securities as s}
                      <tr>
                        <td>{s.maturity}</td>
                        <td>{s.cusip}</td>
                        <td>{typeLabel(s.productType)}</td>
                        <td class="num">{s.couponRate === null ? "—" : `${s.couponRate}%`}</td>
                        <td class="num">{usd(s.face)}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </td>
            </tr>
          {/if}
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  input {
    width: 6em;
    font-family: var(--mono);
    font-size: 13px;
    text-align: right;
    padding: 4px 6px;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  button {
    font-family: var(--sans);
    font-size: 13px;
    color: var(--accent);
    background: none;
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 3px 10px;
    cursor: pointer;
  }
  tr.binding td:nth-child(5) {
    font-weight: 600;
  }
  tr.detail > td {
    padding: 0 0 12px;
    background: #f8f9fb;
  }
  tr.detail table {
    font-size: 13px;
  }
</style>
