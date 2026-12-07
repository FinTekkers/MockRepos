<!-- SOFR compounding starter: pick an interest period and a convention
     (plain, lookback or observation shift), see the compounded rate, the
     interest on a notional and the daily table; plus the 30/90/180-day SOFR
     Averages and the (rebased) SOFR Index as of the period end. Every number
     comes from $lib/sofr/sofr.ts, run in the browser on the server load's
     fixings. Styling follows the other MockRepos pages. -->
<script lang="ts">
  import {
    AVERAGE_WINDOWS,
    compound,
    interest,
    lastUsableEnd,
    rateFromIndex,
    sofrAverage,
    sofrIndex,
    toSeries,
    type Method,
  } from "$lib/sofr/sofr";
  import { dateLabel, formatMoney, formatPct } from "$lib/sofr/format";
  import type { SofrPageData } from "$lib/sofr/types";

  export let data: SofrPageData;

  const METHODS: { id: Method; label: string }[] = [
    { id: "plain", label: "Plain (no lag)" },
    { id: "lookback", label: "Lookback, no shift" },
    { id: "shift", label: "Observation shift" },
  ];

  $: series = toSeries(data.fixings);
  $: first = series.dates[0];
  $: maxEnd = series.dates.length ? lastUsableEnd(series) : undefined;
  $: index = sofrIndex(series);
  $: indexOn = new Map(index.map((p) => [p.date, p.index]));

  let start = "2026-08-31";
  let end = "2026-11-30";
  let method: Method = "shift";
  let lag = 2;
  let notional = 10_000_000;

  $: result = series.dates.length
    ? compound(series, start, end, { method, lag: Number(lag) || 0 })
    : { ok: false as const, error: data.error ?? "No SOFR fixings were loaded." };
  $: averages = series.dates.length ? AVERAGE_WINDOWS.map((n) => ({ n, r: sofrAverage(series, end, n) })) : [];
  $: indexStart = indexOn.get(start);
  $: indexEnd = indexOn.get(end);
</script>

<svelte:head>
  <title>SOFR compounding · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="sofr-title">
  <h2 id="sofr-title" class="section-title">SOFR compounded in arrears</h2>
  <p>
    Daily SOFR fixings recorded from FinTekkers ({first ? dateLabel(first) : "—"} to
    {series.dates.length ? dateLabel(series.dates[series.dates.length - 1]) : "—"}), compounded the
    New York Fed's way: each business day's rate applies for the calendar days until the next
    business day, ACT/360.
  </p>

  <div class="controls">
    <label class="field">
      <span>Start</span>
      <input type="date" bind:value={start} min={first} max={maxEnd} data-testid="start" />
    </label>
    <label class="field">
      <span>End</span>
      <input type="date" bind:value={end} min={first} max={maxEnd} data-testid="end" />
    </label>
    <label class="field">
      <span>Convention</span>
      <select bind:value={method} data-testid="method">
        {#each METHODS as m}<option value={m.id}>{m.label}</option>{/each}
      </select>
    </label>
    <label class="field">
      <span>Lag (business days)</span>
      <input type="number" min="0" max="10" bind:value={lag} disabled={method === "plain"} data-testid="lag" />
    </label>
    <label class="field">
      <span>Notional (USD)</span>
      <input type="number" min="0" step="1000000" bind:value={notional} data-testid="notional" />
    </label>
  </div>

  {#if !result.ok}
    <p class="status" data-testid="sofr-error">{result.error}</p>
  {:else}
    <p class="summary" data-testid="sofr-summary">
      {formatPct(result.rate)} compounded · interest {formatMoney(interest(Number(notional) || 0, result))} USD
      over {result.interestDays} days
    </p>
    <p class="status">
      Interest period {dateLabel(result.start)} – {dateLabel(result.end)} ({result.interestDays} days)
      {#if method === "shift"}
        · observed {dateLabel(result.observationStart)} – {dateLabel(result.observationEnd)} ({result.compoundingDays}
        days)
      {:else if method === "lookback"}
        · each day uses the fixing {lag} business day{Number(lag) === 1 ? "" : "s"} earlier
      {/if}
      · {result.rows.length} rates · Π = {result.rows[result.rows.length - 1].cumulative.toFixed(10)}
    </p>
  {/if}
</article>

<section class="card block" aria-labelledby="avg-title">
  <h3 id="avg-title" class="panel-title">SOFR Averages and Index as of {dateLabel(end)}</h3>
  <div class="tiles" data-testid="averages">
    {#each averages as a}
      <div class="tile">
        <span class="label">{a.n}-day average</span>
        <span class="value">{a.r.ok ? formatPct(a.r.rate) : "—"}</span>
        {#if !a.r.ok}<span class="label">{a.r.error}</span>{/if}
      </div>
    {/each}
    <div class="tile">
      <span class="label">Index (rebased to 1 on {first})</span>
      <span class="value">{indexEnd !== undefined ? indexEnd.toFixed(8) : "not a business day"}</span>
      {#if indexStart !== undefined && indexEnd !== undefined && result.ok}
        <span class="label">start→end: {formatPct(rateFromIndex(indexStart, indexEnd, result.interestDays))}</span>
      {/if}
    </div>
  </div>
  <div class="note">
    <p>
      An N-day average published on a date compounds SOFR over the N calendar days before it (so it
      uses fixings up to the previous business day). The New York Fed rounds averages to 5 decimals
      and its index (which started at 1.0 on 2 Apr 2018) to 8; this index starts at the first recorded
      fixing instead, so only ratios between dates compare.
    </p>
  </div>
</section>

{#if result.ok}
  <section class="card block" aria-labelledby="daily-title">
    <h3 id="daily-title" class="panel-title">Daily rates</h3>
    <div class="table-wrap">
      <table data-testid="daily-table">
        <thead>
          <tr>
            <th>From</th>
            <th>Fixing date</th>
            <th class="num">SOFR</th>
            <th class="num">Days</th>
            <th class="num">1 + r·n/360</th>
            <th class="num">Cumulative</th>
          </tr>
        </thead>
        <tbody>
          {#each result.rows as r (r.date)}
            <tr class:weekend={r.days > 1}>
              <td>{dateLabel(r.date)}</td>
              <td>{r.rateDate === r.date ? "" : dateLabel(r.rateDate)}</td>
              <td class="num">{formatPct(r.rate, 2)}</td>
              <td class="num">{r.days}</td>
              <td class="num">{(1 + (r.rate * r.days) / 360).toFixed(10)}</td>
              <td class="num">{r.cumulative.toFixed(10)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Rows weighted more than one day (weekends, holidays) are shaded. Rate =
        (Π − 1) × 360 / {result.compoundingDays}; interest = notional × rate × {result.interestDays} / 360.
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
  input[type="number"] {
    width: 9em;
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
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: 12px;
  }
  .tile {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: 10px;
  }
  .tile .label {
    font-size: 13px;
    color: var(--muted);
  }
  .tile .value {
    font-family: var(--mono);
    font-size: 20px;
    font-weight: 500;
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
    padding: 6px 10px;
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
  tr.weekend td {
    background: #f5f7fb;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
