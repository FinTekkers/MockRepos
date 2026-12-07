<!-- Open fails by age (business days past the expected settle date), with
     their value and penalty estimate. Every bucket is listed. -->
<script lang="ts">
  import type { AgingLine } from "$lib/settlement/tracker";
  import { usd, usdCents } from "$lib/settlement/format";

  export let lines: AgingLine[];

  $: total = lines.reduce((t, l) => ({ count: t.count + l.count, value: t.value + l.value, penalty: t.penalty + l.penalty }), {
    count: 0,
    value: 0,
    penalty: 0,
  });
</script>

<section class="card" aria-labelledby="aging-title">
  <div class="card-top">
    <h2 id="aging-title">Fails ageing</h2>
    <span class="note">Business days past expected settle date · US calendar</span>
  </div>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th>Age (business days)</th>
          <th class="num">Fails</th>
          <th class="num">Value</th>
          <th class="num">Penalty (est.)</th>
        </tr>
      </thead>
      <tbody>
        {#each lines as l (l.bucket)}
          <tr data-bucket={l.bucket}>
            <td>{l.bucket}</td>
            <td class="num">{l.count}</td>
            <td class="num">{usd(l.value)}</td>
            <td class="num">{usdCents(l.penalty)}</td>
          </tr>
        {/each}
        <tr class="total">
          <td>Total</td>
          <td class="num">{total.count}</td>
          <td class="num">{usd(total.value)}</td>
          <td class="num">{usdCents(total.penalty)}</td>
        </tr>
      </tbody>
    </table>
  </div>
</section>

<style>
  .total td {
    font-weight: 600;
  }
</style>
