<!-- FX revaluation starter: an ILLUSTRATIVE multi-currency book revalued to
     USD on FinTekkers' recorded FX closes, with the change between two dates
     split into local (price), FX and cross effects by currency. The server
     load (+page.server.ts) brings the closes, the book and its synthetic
     local prices; every number here comes from attribute()
     ($lib/reval/attribution.ts), recomputed in the browser when a date
     changes. Styling follows the other MockRepos pages (ft-theme tokens,
     cards, mono inputs). -->
<script lang="ts">
  import { attribute, type Attribution } from "$lib/reval/attribution";
  import { describeFix } from "$lib/reval/fx";
  import type { RevalPageData } from "$lib/reval/types";
  import {
    dateLabel,
    formatLocal,
    formatPct,
    formatUsd,
    formatUsdPerUnit,
  } from "$lib/reval/format";

  export let data: RevalPageData;

  let from = data.earliestDate ?? "";
  let to = data.latestDate ?? "";

  type Result = { ok: true; a: Attribution } | { ok: false; error: string };
  function run(f: string, t: string): Result {
    if (!f || !t) return { ok: false, error: "No FX closes were loaded." };
    try {
      return { ok: true, a: attribute(data.book, data.localPrices, data.pairs, f, t) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  $: result = run(from, to);
  $: unavailable = data.pairs.filter((p) => p.error).map((p) => `${p.pair}: ${p.error}`);

  // Bars: one row per currency, three bars (local, FX, cross) on one
  // shared zero-centred USD axis.
  const SERIES = [
    { key: "local", label: "Local (price)", color: "#2a78d6" },
    { key: "fx", label: "FX", color: "#eb6834" },
    { key: "cross", label: "Cross", color: "#1baf7a" },
  ] as const;
  const W = 640;
  const LABEL_W = 56;
  const BAR_H = 9;
  const GAP = 2;
  const ROW_H = 3 * BAR_H + 2 * GAP + 16;
  $: rows = result.ok ? result.a.byCurrency : [];
  $: maxAbs = Math.max(1, ...rows.flatMap((r) => [Math.abs(r.local), Math.abs(r.fx), Math.abs(r.cross)]));
  $: half = (W - LABEL_W - 8) / 2;
  $: zeroX = LABEL_W + 4 + half;
  $: barX = (v: number) => (v >= 0 ? zeroX : zeroX - (Math.abs(v) / maxAbs) * half);
  $: barW = (v: number) => Math.max(1, (Math.abs(v) / maxAbs) * half);
</script>

<svelte:head>
  <title>FX revaluation · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="reval-title">
  <h2 id="reval-title" class="section-title">FX revaluation and P&amp;L attribution</h2>
  <p>
    An <strong>illustrative</strong> book (cash and securities in seven currencies, with
    <strong>synthetic</strong> local prices, not market data) revalued to USD on
    FinTekkers' recorded FX spot closes. The change in USD value between two dates is
    split into the local price effect, the FX effect and their cross term.
  </p>

  <div class="controls">
    <label class="field">
      <span>From</span>
      <input
        type="date"
        bind:value={from}
        min={data.earliestDate ?? undefined}
        max={data.latestDate ?? undefined}
        data-testid="from-date"
      />
    </label>
    <label class="field">
      <span>To</span>
      <input
        type="date"
        bind:value={to}
        min={data.earliestDate ?? undefined}
        max={data.latestDate ?? undefined}
        data-testid="to-date"
      />
    </label>
  </div>

  {#if !result.ok}
    <p class="status">{result.error}</p>
  {:else}
    <p class="summary" data-testid="summary">
      USD {formatUsd(result.a.total.mv0)} → {formatUsd(result.a.total.mv1)}
      ({formatUsd(result.a.total.total, true)}): local {formatUsd(result.a.total.local, true)},
      FX {formatUsd(result.a.total.fx, true)}, cross {formatUsd(result.a.total.cross, true)}
    </p>
    {#each result.a.notes as note}<p class="status">{note}</p>{/each}
  {/if}
  {#each unavailable as u}<p class="status">Unavailable: {u}</p>{/each}
</article>

{#if result.ok}
  <section class="card block" aria-labelledby="attr-title">
    <h3 id="attr-title" class="panel-title">
      By currency, {dateLabel(result.a.from)} → {dateLabel(result.a.to)} (USD)
    </h3>
    <div class="table-wrap">
      <table data-testid="currency-table">
        <thead>
          <tr>
            <th>CCY</th>
            <th>FX from → to (USD per unit)</th>
            <th class="num">FX move</th>
            <th class="num">MV from</th>
            <th class="num">MV to</th>
            <th class="num">Local</th>
            <th class="num">FX</th>
            <th class="num">Cross</th>
            <th class="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {#each result.a.byCurrency as r (r.currency)}
            <tr>
              <td>{r.currency}</td>
              <td title="{describeFix(r.fx0)} → {describeFix(r.fx1)}">
                {#if r.fx0.pair}
                  {formatUsdPerUnit(r.fx0.usdPerUnit)} → {formatUsdPerUnit(r.fx1.usdPerUnit)}
                  <span class="muted">({r.fx0.inverted ? `1 ÷ ${r.fx0.pair}` : r.fx0.pair})</span>
                {:else}
                  1 (base)
                {/if}
              </td>
              <td class="num">{formatPct(r.fxChangePct)}</td>
              <td class="num">{formatUsd(r.mv0)}</td>
              <td class="num">{formatUsd(r.mv1)}</td>
              <td class="num">{formatUsd(r.local, true)}</td>
              <td class="num">{formatUsd(r.fx, true)}</td>
              <td class="num">{formatUsd(r.cross, true)}</td>
              <td class="num strong">{formatUsd(r.total, true)}</td>
            </tr>
          {/each}
          <tr class="total">
            <td>All</td>
            <td></td>
            <td></td>
            <td class="num">{formatUsd(result.a.total.mv0)}</td>
            <td class="num">{formatUsd(result.a.total.mv1)}</td>
            <td class="num">{formatUsd(result.a.total.local, true)}</td>
            <td class="num">{formatUsd(result.a.total.fx, true)}</td>
            <td class="num">{formatUsd(result.a.total.cross, true)}</td>
            <td class="num strong">{formatUsd(result.a.total.total, true)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="legend" aria-hidden="true">
      {#each SERIES as s}<span><i style="background:{s.color}"></i>{s.label}</span>{/each}
    </div>
    <svg
      viewBox="0 0 {W} {rows.length * ROW_H + 8}"
      class="bars"
      role="img"
      aria-label="Local, FX and cross effect in USD by currency"
      data-testid="bars"
    >
      <line x1={zeroX} x2={zeroX} y1="0" y2={rows.length * ROW_H + 8} class="zero" />
      {#each rows as r, i (r.currency)}
        <text x="0" y={i * ROW_H + 8 + (3 * BAR_H + 2 * GAP) / 2 + 4} class="ccy">{r.currency}</text>
        {#each SERIES as s, j}
          <rect
            x={barX(r[s.key])}
            y={i * ROW_H + 8 + j * (BAR_H + GAP)}
            width={barW(r[s.key])}
            height={BAR_H}
            rx="2"
            fill={s.color}
          >
            <title>{r.currency} {s.label}: USD {formatUsd(r[s.key], true)}</title>
          </rect>
        {/each}
      {/each}
    </svg>
    <div class="note">
      <p>
        Local = (L₁ − L₀)·X₀, FX = L₀·(X₁ − X₀), cross = (L₁ − L₀)·(X₁ − X₀), where L is the
        local market value and X is USD per unit. They sum to the change in USD value. Cash
        is all FX effect; USD is all local. JPY, CHF and CAD are quoted USD/XXX, so X = 1 ÷
        the quote. Hover a bar or an FX cell for detail.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="pos-title">
    <h3 id="pos-title" class="panel-title">By position (illustrative book)</h3>
    <div class="table-wrap">
      <table data-testid="position-table">
        <thead>
          <tr>
            <th>Position</th>
            <th>CCY</th>
            <th class="num">Quantity</th>
            <th class="num">Price from → to (local)</th>
            <th class="num">Local</th>
            <th class="num">FX</th>
            <th class="num">Cross</th>
            <th class="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {#each result.a.positions as p (p.position.id)}
            <tr>
              <td>{p.position.name}</td>
              <td>{p.position.currency}</td>
              <td class="num">{formatLocal(p.position.quantity, "JPY")}</td>
              <td class="num">
                {#if p.position.kind === "cash"}cash{:else}
                  {formatLocal(p.v0.localPrice, p.position.currency)} → {formatLocal(
                    p.v1.localPrice,
                    p.position.currency
                  )}
                {/if}
              </td>
              <td class="num">{formatUsd(p.local, true)}</td>
              <td class="num">{formatUsd(p.fx, true)}</td>
              <td class="num">{formatUsd(p.cross, true)}</td>
              <td class="num strong">{formatUsd(p.total, true)}</td>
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
  input {
    padding: 7px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
  }
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(15px, 2.6vw, 18px);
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
    overflow-wrap: anywhere;
  }
  .narrative .status {
    font-size: 14px;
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
  .strong,
  tr.total td {
    font-weight: 600;
  }
  .muted {
    color: var(--muted);
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    font-size: 13px;
    color: var(--muted);
  }
  .legend i {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 6px;
    border-radius: 2px;
  }
  .bars {
    width: 100%;
    max-width: 760px;
    height: auto;
  }
  .bars .zero {
    stroke: var(--line);
    stroke-width: 1;
  }
  .bars .ccy {
    font-family: var(--mono);
    font-size: 12px;
    fill: var(--muted);
  }
  .bars rect:hover {
    opacity: 0.8;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
