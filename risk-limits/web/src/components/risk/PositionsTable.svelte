<!-- The book: each position's face, price and the valuation service's
     market value, modified duration and DV01. A security in breach of the
     per-security DV01 limit is red, one at its warn level amber. -->
<script lang="ts">
  import type { BookRow } from "$lib/risk/book";
  import type { LimitStatus } from "$lib/risk/limits";
  import { face, typeLabel, usd, years } from "$lib/risk/format";

  export let rows: BookRow[];
  export let limits: LimitStatus[];
  export let selection: string;

  $: perSecurity = new Map(
    limits
      .filter((l) => l.limit.kind === "SECURITY_DV01")
      .flatMap((l) => l.checks)
      .map((c) => [c.subject, c.status])
  );
  $: sorted = [...rows].sort((a, b) => Math.abs(b.dv01 ?? 0) - Math.abs(a.dv01 ?? 0));
</script>

<section class="card" aria-labelledby="positions-title">
  <div class="card-top">
    <h2 id="positions-title">Positions</h2>
    <span class="note">{selection}; largest DV01 first</span>
  </div>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th scope="col">CUSIP</th>
          <th scope="col">Type</th>
          <th scope="col">Maturity</th>
          <th scope="col" class="num">Face</th>
          <th scope="col" class="num">Price</th>
          <th scope="col" class="num">Market value</th>
          <th scope="col" class="num">Mod. duration</th>
          <th scope="col" class="num">DV01</th>
        </tr>
      </thead>
      <tbody>
        {#each sorted as row (row.securityId)}
          {@const status = perSecurity.get(row.cusip) ?? "OK"}
          <tr class={status.toLowerCase()} data-cusip={row.cusip}>
            <td>{row.cusip}</td>
            <td class="muted">{typeLabel(row.productType)}</td>
            <td class="muted">{row.maturity}</td>
            <td class="num">{face(row.quantity)}</td>
            <td class="num">{row.raw.price ?? "—"}</td>
            {#if row.unvalued}
              <td class="num muted" colspan="3">Unvalued: {row.unvalued}</td>
            {:else}
              <td class="num">{usd(row.marketValue)}</td>
              <td class="num">{years(row.modifiedDuration)}</td>
              <td class="num" title={row.raw.dv01}>{usd(row.dv01)}</td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>
