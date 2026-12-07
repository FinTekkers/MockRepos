<!-- FX forwards starter: spot, spot date and a tenor table for any pair of
     the seven currencies, crosses included. The server load (+page.server.ts)
     brings the recorded closes, SOFR, holiday calendars and illustrative
     deposit rates; every number here comes from buildQuote ($lib/fx/quote.ts),
     recomputed in the browser when a control changes. Styling follows the
     other MockRepos pages (ft-theme tokens, cards, mono toggles). -->
<script lang="ts">
  import { buildQuote } from "$lib/fx/quote";
  import { CURRENCY_INFO, marketPair } from "$lib/fx/currencies";
  import { CURRENCIES, TENORS, type Currency, type FxPageData, type Tenor } from "$lib/fx/types";
  import { dateLabel, formatPct, formatPoints, formatRate } from "$lib/fx/format";

  export let data: FxPageData;

  let base: Currency = "EUR";
  let quote: Currency = "USD";
  let tradeDate = data.latestDate ?? "";
  let tenor: Tenor = "3M";

  $: result = tradeDate
    ? buildQuote({
        base,
        quote,
        tradeDate,
        pairs: data.pairs,
        sofr: data.sofr.closes,
        holidays: data.holidays,
        depositRates: data.depositRates,
      })
    : { ok: false as const, error: "No closes were loaded." };
  $: selected = result.ok ? result.rows.find((r) => r.tenor === tenor) : undefined;
  $: market = marketPair(base, quote);
  $: unavailable = [
    ...data.pairs.filter((p) => p.error).map((p) => `${p.pair}: ${p.error}`),
    ...(data.sofr.error ? [`SOFR: ${data.sofr.error}`] : []),
  ];

  function swap(): void {
    [base, quote] = [quote, base];
  }
</script>

<svelte:head>
  <title>FX forwards · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="fx-title">
  <h2 id="fx-title" class="section-title">FX spot and forwards</h2>
  <p>
    Spot from FinTekkers' recorded daily closes, crosses built through USD,
    value dates on each centre's holiday calendar, and forward points from
    covered interest parity. USD uses the SOFR fixing; other currencies use
    <strong>illustrative</strong> deposit rates, not market data.
  </p>

  <div class="controls">
    <label class="field">
      <span>Base</span>
      <select bind:value={base} data-testid="base">
        {#each CURRENCIES as c}<option value={c}>{c}</option>{/each}
      </select>
    </label>
    <button type="button" class="toggle swap" on:click={swap} aria-label="Swap base and quote">⇄</button>
    <label class="field">
      <span>Quote</span>
      <select bind:value={quote} data-testid="quote">
        {#each CURRENCIES as c}<option value={c}>{c}</option>{/each}
      </select>
    </label>
    <label class="field">
      <span>Trade date</span>
      <input
        type="date"
        bind:value={tradeDate}
        min={data.earliestDate ?? undefined}
        max={data.latestDate ?? undefined}
        data-testid="trade-date"
      />
    </label>
    <div class="group" role="group" aria-label="Tenor">
      {#each TENORS as t}
        <button type="button" class="toggle" aria-pressed={t === tenor} on:click={() => (tenor = t)}
          >{t}</button
        >
      {/each}
    </div>
  </div>

  {#if !result.ok}
    <p class="status">{result.error}</p>
  {:else}
    <p class="summary" data-testid="fx-summary">
      {base}/{quote} spot {formatRate(result.spot.rate, quote)} for value {dateLabel(result.spotDate)}
      {#if selected?.outright != null}
        · {tenor} outright {formatRate(selected.outright, quote)} ({formatPoints(selected.points)} pts)
        for value {dateLabel(selected.valueDate)}
      {:else if selected}
        · no {tenor} date for this pair
      {/if}
    </p>
    <p class="status">
      Spot = {result.spot.formula}
      {#each result.spot.legs as leg}
        · {leg.base}/{leg.quote} {formatRate(leg.rate, leg.quote)} ({leg.date})
      {/each}
      {#if market[0] !== base}
        · the market usually quotes this pair as {market[0]}/{market[1]}
      {/if}
    </p>
    {#each result.notes as note}<p class="status">{note}</p>{/each}
  {/if}
  {#each unavailable as u}<p class="status">Unavailable: {u}</p>{/each}
</article>

{#if result.ok}
  <section class="card block" aria-labelledby="tenor-title">
    <h3 id="tenor-title" class="panel-title">Tenors from {dateLabel(result.tradeDate)}</h3>
    <div class="table-wrap">
      <table data-testid="tenor-table">
        <thead>
          <tr>
            <th>Tenor</th>
            <th>Value date</th>
            <th class="num">Days</th>
            <th class="num">{base} rate</th>
            <th class="num">{quote} rate</th>
            <th class="num">Points</th>
            <th class="num">Outright</th>
          </tr>
        </thead>
        <tbody>
          <tr class="spot">
            <td>SPOT</td>
            <td>{dateLabel(result.spotDate)}</td>
            <td class="num">0</td>
            <td class="num"></td>
            <td class="num"></td>
            <td class="num">0.00</td>
            <td class="num">{formatRate(result.spot.rate, quote)}</td>
          </tr>
          {#each result.rows as row (row.tenor)}
            <tr class:selected={row.tenor === tenor}>
              <td>{row.tenor}</td>
              <td>{dateLabel(row.valueDate)}</td>
              <td class="num">{row.days ?? "—"}</td>
              <td class="num" title={row.rateBase?.source}>{formatPct(row.rateBase?.rate)}</td>
              <td class="num" title={row.rateQuote?.source}>{formatPct(row.rateQuote?.rate)}</td>
              <td class="num">{formatPoints(row.points)}</td>
              <td class="num">{formatRate(row.outright, quote)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        ON is value today and TN value tomorrow (both before spot, so negative days).
        Points = (outright − spot) × {quote === "JPY" ? "100" : "10,000"}. Day count:
        {base} ACT/{CURRENCY_INFO[base].basis}, {quote} ACT/{CURRENCY_INFO[quote].basis}.
        Hover a rate for its source.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="cal-title">
    <h3 id="cal-title" class="panel-title">Calendars</h3>
    <p class="status">Applied: {result.calendars.join(", ")}</p>
    {#if result.skipped.length}
      <ul class="skipped" data-testid="skipped">
        {#each result.skipped as s}
          <li>{dateLabel(s.date)}: {s.name} ({CURRENCY_INFO[s.currency].centre}, {s.currency})</li>
        {/each}
      </ul>
    {:else}
      <p class="status">No holidays skipped for these dates (weekends only).</p>
    {/if}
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
  .toggle.swap {
    border: 1px solid var(--line);
    border-radius: 8px;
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
  tr.spot td {
    color: var(--muted);
  }
  tr.selected td {
    background: #eef3ff;
    font-weight: 600;
  }
  .skipped {
    margin: 0;
    padding-left: 18px;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
