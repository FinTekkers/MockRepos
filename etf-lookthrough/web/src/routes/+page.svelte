<!-- ETF look-through starter: an illustrative account holding SPY and three
     of SPY's largest stocks directly, seen through SPY's published holdings.
     Every number comes from the server load (+page.server.ts →
     $lib/server/lookthrough.ts → $lib/lookthrough/lookthrough.ts). Styling
     follows the other MockRepos pages (ft-theme tokens, cards, mono tables).
     The sector bars are plain HTML: one series, so no legend; the value is
     written beside each bar and repeated in its hover title. -->
<script lang="ts">
  import { bp, dateLabel, pct, usd } from "$lib/lookthrough/format";
  import type { LookthroughPageData } from "$lib/lookthrough/types";

  export let data: LookthroughPageData;

  const SHOW = [15, 30, 100];
  let rows = 15;
  $: shown = data.exposures.slice(0, rows);
  $: maxSector = Math.max(...data.sectors.map((s) => s.share), 0.0001);
  $: changes = data.changes;
  $: moved = changes ? changes.changes.slice(0, 10) : [];
  const spyValue = data.positions.find((p) => p.ticker === "SPY")?.value ?? 0;
</script>

<svelte:head>
  <title>ETF look-through · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="lt-title">
  <h2 id="lt-title" class="section-title">ETF look-through</h2>
  <p>
    What an account really owns once its SPY position is replaced by SPY's published holdings. The
    account below is <strong>illustrative</strong> (invented quantities), priced at FinTekkers' recorded closes on
    {dateLabel(data.valuationDate)}, the date of SSGA's latest holdings file here.
  </p>
  {#if data.positions.length}
    <p class="summary" data-testid="lt-summary">
      {usd(data.accountValue)} · top 10 names {pct(data.concentration.share, 1)} · overlap with SPY {pct(data.overlap.overlap, 1)}
    </p>
    <div class="table-wrap">
      <table data-testid="positions">
        <caption>{data.accountLabel}</caption>
        <thead>
          <tr><th>Position</th><th class="num">Quantity</th><th class="num">Close</th><th class="num">Value</th><th class="num">Share</th></tr>
        </thead>
        <tbody>
          {#each data.positions as p}
            <tr>
              <th scope="row">{p.ticker}</th>
              <td class="num">{p.quantity}</td>
              <td class="num">{p.price.toFixed(2)}</td>
              <td class="num">{usd(p.value)}</td>
              <td class="num">{pct(p.value / data.accountValue, 1)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
  {#each data.errors as e}<p class="status">Unavailable: {e}</p>{/each}
</article>

{#if data.overlap.lines.length}
  <section class="card block callout" aria-labelledby="ov-title" data-testid="overlap">
    <h3 id="ov-title" class="panel-title">Overlap: you hold these twice</h3>
    <p>
      {data.overlap.lines.map((l) => l.ticker).join(", ")} are held directly and again inside SPY.
      {usd(data.overlap.doubledUp)} of direct holdings sits on top of SPY's own positions in them, so the account is
      far heavier in these names than the index it holds.
    </p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Name</th><th class="num">Direct</th><th class="num">Via SPY</th><th class="num">Account weight</th><th class="num">SPY weight</th><th class="num">Over SPY</th></tr>
        </thead>
        <tbody>
          {#each data.overlap.lines as l}
            <tr>
              <th scope="row">{l.ticker}</th>
              <td class="num">{usd(l.direct)}</td>
              <td class="num">{usd(l.viaFund)}</td>
              <td class="num">{pct(l.accountWeight)}</td>
              <td class="num">{pct(l.fundWeight)}</td>
              <td class="num">{l.active > 0 ? "+" : ""}{pct(l.active)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="note-line">
      Overlap with SPY = Σ min(account weight, SPY weight) over every name = {pct(data.overlap.overlap, 1)}. 100 % would mean
      the account is SPY.
    </p>
  </section>
{/if}

<section class="card block" aria-labelledby="ex-title">
  <h3 id="ex-title" class="panel-title">Exposure by underlying name</h3>
  <div class="controls">
    <div class="group" role="group" aria-label="Rows">
      {#each SHOW as n}
        <button type="button" class="toggle" aria-pressed={rows === n} on:click={() => (rows = n)}>Top {n}</button>
      {/each}
    </div>
    <span class="status">{data.exposures.length} lines · HHI {data.concentration.hhi.toFixed(4)} (≈ {data.concentration.effectiveN.toFixed(1)} equal positions)</span>
  </div>
  <div class="table-wrap">
    <table data-testid="exposures">
      <thead>
        <tr><th>#</th><th>Ticker</th><th>Name</th><th>Sector</th><th class="num">Direct</th><th class="num">Via SPY</th><th class="num">Total</th><th class="num">Share</th></tr>
      </thead>
      <tbody>
        {#each shown as e, i}
          <tr>
            <td>{i + 1}</td>
            <th scope="row">{e.ticker}</th>
            <td class="name">{e.name}</td>
            <td class="name">{e.sector}</td>
            <td class="num">{e.direct ? usd(e.direct) : "—"}</td>
            <td class="num">{usd(e.viaFunds)}</td>
            <td class="num">{usd(e.total)}</td>
            <td class="num">{pct(e.share)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <div class="note">
    <p>
      Via SPY = SPY position ({usd(spyValue)}) × the name's weight on {dateLabel(data.valuationDate)}. SPY's published
      weights sum to {data.weightSum.toFixed(3)} %; the rest is the "Unallocated fund weight" line, so the totals add up to
      the account value.
    </p>
  </div>
</section>

<section class="card block" aria-labelledby="sec-title">
  <h3 id="sec-title" class="panel-title">Sector breakdown (look-through)</h3>
  <ul class="bars" data-testid="sectors">
    {#each data.sectors as s}
      <li title="{s.sector}: {pct(s.share)} ({usd(s.value)})">
        <span class="bar-label">{s.sector}</span>
        <span class="bar-track"><span class="bar" style="width: {(s.share / maxSector) * 100}%"></span></span>
        <span class="bar-value">{pct(s.share, 1)}</span>
      </li>
    {/each}
  </ul>
  <div class="note">
    <p>
      <strong>Illustrative sectors.</strong> SSGA's file leaves its Sector column blank, so sectors here are hand-assigned
      GICS-style labels (scripts/sectors.py), not market data; a few unfamiliar names are Unclassified.
    </p>
  </div>
</section>

{#if changes}
  <section class="card block" aria-labelledby="chg-title">
    <h3 id="chg-title" class="panel-title">SPY weight changes, {dateLabel(changes.from)} → {dateLabel(changes.to)}</h3>
    <p class="status" data-testid="changes-summary">
      Added {changes.added.join(", ") || "none"} · removed {changes.removed.join(", ") || "none"} · {changes.sharesChanged} share
      counts changed beyond fund flows (median share ratio {changes.fundFlow.toFixed(5)}) · turnover {pct(changes.turnover)}
    </p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>Ticker</th><th>Name</th><th class="num">Before</th><th class="num">After</th><th class="num">Change</th><th>Why</th></tr>
        </thead>
        <tbody>
          {#each moved as c}
            <tr>
              <th scope="row">{c.ticker}</th>
              <td class="name">{c.name}</td>
              <td class="num">{pct(c.before, 3)}</td>
              <td class="num">{pct(c.after, 3)}</td>
              <td class="num">{bp(c.deltaBp)}</td>
              <td>{c.kind}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        "price drift": the share count moved only with the fund's creations and redemptions, so the weight changed with the
        price. "shares changed": the count moved by more than 0.1 % beyond that (an index or corporate event).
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
  .narrative .status,
  .status {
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
  caption {
    caption-side: top;
    text-align: left;
    padding-bottom: 6px;
    font-family: var(--sans);
    font-size: 13px;
    color: var(--muted);
  }
  td.name {
    font-family: var(--sans);
    max-width: 22ch;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .callout {
    border-left: 4px solid var(--accent);
  }
  .callout p {
    margin: 0;
    max-width: 72ch;
    font-size: 15px;
    line-height: 1.6;
    color: #33404f;
  }
  .callout .note-line {
    font-size: 14px;
    color: var(--muted);
  }
  .bars {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .bars li {
    display: grid;
    grid-template-columns: minmax(120px, 210px) 1fr 64px;
    align-items: center;
    gap: 10px;
    font-size: 14px;
  }
  .bar-label {
    color: var(--ink);
  }
  .bar-track {
    height: 14px;
  }
  .bar {
    display: block;
    height: 100%;
    min-width: 2px;
    background: var(--accent);
    border-radius: 0 4px 4px 0;
  }
  .bar-value {
    font-family: var(--mono);
    text-align: right;
    color: var(--ink);
  }
  caption {
    caption-side: top;
    text-align: left;
    padding-bottom: 6px;
    font-family: var(--sans);
    font-size: 13px;
    color: var(--muted);
  }
  td.name {
    font-family: var(--sans);
    max-width: 22ch;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .callout {
    border-left: 4px solid var(--accent);
  }
  .callout p {
    margin: 0;
    max-width: 72ch;
    font-size: 15px;
    line-height: 1.6;
    color: #33404f;
  }
  .callout .note-line {
    font-size: 14px;
    color: var(--muted);
  }
  .bars {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .bars li {
    display: grid;
    grid-template-columns: minmax(120px, 210px) 1fr 64px;
    align-items: center;
    gap: 10px;
    font-size: 14px;
  }
  .bar-label {
    color: var(--ink);
  }
  .bar-track {
    height: 14px;
  }
  .bar {
    display: block;
    height: 100%;
    min-width: 2px;
    background: var(--accent);
    border-radius: 0 4px 4px 0;
  }
  .bar-value {
    font-family: var(--mono);
    text-align: right;
    color: var(--ink);
  }
</style>

