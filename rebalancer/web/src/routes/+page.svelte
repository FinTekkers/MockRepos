<!-- Rebalancer starter: an illustrative (synthetic) account valued on
     FinTekkers' recorded closes, its drift from target weights against a
     band, and a whole-share trade list back to target (full) or investing
     new cash only (cash-flow mode), with a cash buffer and a minimum trade
     size. The server load (+page.server.ts) brings the account, targets and
     closes; every number here comes from $lib/rebal/rebalance.ts,
     recomputed in the browser when a control changes. Styling follows the
     other MockRepos pages (ft-theme tokens, cards, mono tables), from
     portfolio-performance's page. -->
<script lang="ts">
  import DriftBar from "$lib/rebal/DriftBar.svelte";
  import { monthEnds, needsRebalance, pricesOn, proposeTrades, snapshot, type Mode } from "$lib/rebal/rebalance";
  import { dateLabel, money, shares, signed, weight } from "$lib/rebal/format";
  import type { BandKind, RebalPageData, Settings } from "$lib/rebal/types";

  export let data: RebalPageData;

  const acct = data.account;
  const BANDS: Record<BandKind, number[]> = { absolute: [0.02, 0.03, 0.05, 0.1], relative: [0.1, 0.2, 0.25, 0.5] };
  const BUFFERS = [0, 0.01, 0.02, 0.05];
  const MIN_TRADES = [0, 100, 500, 1000];

  const dates = monthEnds(Object.values(data.closes).flatMap((c) => c.map((x) => x.date)));
  let asOf = dates[0] ?? "";
  let mode: Mode = "full";
  let bandKind: BandKind = data.settings.band.kind;
  let bandValue = data.settings.band.value;
  let cashBuffer = data.settings.cashBuffer;
  let minTrade = data.settings.minTrade;
  let showAnyway = false;

  function setKind(k: BandKind): void {
    if (k === bandKind) return;
    bandKind = k;
    bandValue = k === "absolute" ? 0.05 : 0.25;
  }

  const options = (list: number[], current: number) => (list.includes(current) ? list : [...list, current].sort((a, b) => a - b));
  const bandLabel = (k: BandKind, v: number) => (k === "absolute" ? `±${+(v * 100).toFixed(2)} pts` : `±${+(v * 100).toFixed(2)}% of target`);

  function compute(p: Record<string, number>, st: Settings, m: Mode) {
    try {
      const before = snapshot(acct.holdings, acct.cash, p, st);
      return { before, proposal: proposeTrades(acct.holdings, acct.cash, p, st, m), error: "" };
    } catch (e) {
      return { before: undefined, proposal: undefined, error: e instanceof Error ? e.message : String(e) };
    }
  }

  $: settings = { targets: data.settings.targets, band: { kind: bandKind, value: bandValue }, cashBuffer, minTrade } as Settings;
  $: priced = pricesOn(data.closes, asOf);
  $: prices = Object.fromEntries(Object.entries(priced).map(([t, p]) => [t, p.close]));
  $: result = compute(prices, settings, mode);
  $: error = result.error;
  $: before = result.before;
  $: proposal = result.proposal;
  $: needed = before ? needsRebalance(before) : false;
  $: breached = before ? before.rows.filter((r) => r.breach).map((r) => r.ticker) : [];
  $: showTrades = mode === "cashflow" || needed || showAnyway;
  $: edgeOf = (target: number) => (bandKind === "absolute" ? bandValue : target > 0 ? bandValue * target : Infinity);
  $: scale = before
    ? Math.max(...before.rows.map((r) => Math.abs(r.drift)), ...before.rows.map((r) => (Number.isFinite(edgeOf(r.target)) ? edgeOf(r.target) : 0))) * 1.15 || 0.01
    : 0.01;
  $: closeDates = [...new Set(Object.values(priced).map((p) => p.date))];
</script>

<svelte:head>
  <title>Rebalancer · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="rebal-title">
  <h2 id="rebal-title" class="section-title">Rebalancer</h2>
  <p>
    How far an account has drifted from its target weights, whether any asset is outside its band, and the whole-share
    trades that bring it back: a full rebalance to target, or cash-flow only (invest the spare cash, sell nothing).
  </p>
  <p class="label" data-testid="account-label">
    <strong>{acct.name}.</strong> Illustrative holdings and cash, not a real account; valued on FinTekkers' recorded
    closes.
  </p>

  <div class="controls">
    <label class="field">
      <span>As of (close)</span>
      <select bind:value={asOf} data-testid="as-of">
        {#each dates as d}<option value={d}>{d}</option>{/each}
      </select>
    </label>
    <div class="group" role="group" aria-label="Mode">
      <button type="button" class="toggle" aria-pressed={mode === "full"} on:click={() => (mode = "full")}>Full rebalance</button>
      <button type="button" class="toggle" aria-pressed={mode === "cashflow"} on:click={() => (mode = "cashflow")}
        >Cash-flow only</button
      >
    </div>
    <div class="group" role="group" aria-label="Band type">
      <button type="button" class="toggle" aria-pressed={bandKind === "absolute"} on:click={() => setKind("absolute")}>Absolute</button>
      <button type="button" class="toggle" aria-pressed={bandKind === "relative"} on:click={() => setKind("relative")}>Relative</button>
    </div>
    <label class="field">
      <span>Band</span>
      <select bind:value={bandValue} data-testid="band">
        {#each options(BANDS[bandKind], bandValue) as v}<option value={v}>{bandLabel(bandKind, v)}</option>{/each}
      </select>
    </label>
    <label class="field">
      <span>Cash buffer</span>
      <select bind:value={cashBuffer} data-testid="buffer">
        {#each options(BUFFERS, cashBuffer) as v}<option value={v}>{weight(v, 0)}</option>{/each}
      </select>
    </label>
    <label class="field">
      <span>Min trade</span>
      <select bind:value={minTrade} data-testid="min-trade">
        {#each options(MIN_TRADES, minTrade) as v}<option value={v}>{money(v).replace(".00", "")}</option>{/each}
      </select>
    </label>
  </div>

  {#if before}
    <p class="summary" data-testid="rebal-summary">
      {money(before.total)} · cash {money(before.cash)} ({weight(before.cashWeight)}) ·
      {#if needed}rebalance: {breached.join(", ")} outside {bandLabel(bandKind, bandValue)}{:else}all within {bandLabel(
          bandKind,
          bandValue
        )}{/if}
    </p>
    <p class="status">Closes of {closeDates.map(dateLabel).join(", ")}.</p>
  {/if}
  {#if error}<p class="status">Cannot value the account: {error}</p>{/if}
  {#each data.errors as e}<p class="status">Unavailable: {e}</p>{/each}
</article>

{#if before && proposal}
  <section class="card block" aria-labelledby="drift-title">
    <h3 id="drift-title" class="panel-title">Current vs target</h3>
    <div class="table-wrap">
      <table data-testid="drift-table">
        <thead>
          <tr>
            <th>Asset</th>
            <th class="num">Shares</th>
            <th class="num">Close</th>
            <th class="num">Value</th>
            <th class="num">Weight</th>
            <th class="num">Target</th>
            <th class="num">Drift</th>
            <th class="num">Of target</th>
            <th class="bar-col">Drift vs band</th>
          </tr>
        </thead>
        <tbody>
          {#each before.rows as r (r.ticker)}
            <tr class:breach={r.breach}>
              <th scope="row">{r.ticker}</th>
              <td class="num">{shares(r.quantity)}</td>
              <td class="num">{money(r.price)}</td>
              <td class="num">{money(r.value)}</td>
              <td class="num">{weight(r.weight)}</td>
              <td class="num">{weight(r.target)}</td>
              <td class="num">{signed(r.drift, 2, " pts")}</td>
              <td class="num">{signed(r.relDrift, 1)}</td>
              <td class="bar-col">
                <DriftBar
                  drift={r.drift}
                  edge={edgeOf(r.target)}
                  {scale}
                  breach={r.breach}
                  label="{r.ticker} drift {signed(r.drift, 2, ' points')}{r.breach ? ', outside the band' : ''}"
                />
              </td>
            </tr>
          {/each}
          <tr>
            <th scope="row">Cash</th>
            <td></td>
            <td></td>
            <td class="num">{money(before.cash)}</td>
            <td class="num">{weight(before.cashWeight)}</td>
            <td class="num">{weight(before.cashTarget)}</td>
            <td class="num">{signed(before.cashWeight - before.cashTarget, 2, " pts")}</td>
            <td></td>
            <td></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Targets are of the invested part, scaled by (1 − {weight(cashBuffer, 0)} cash buffer). Drift is weight − target
        in percentage points; "of target" is drift ÷ target. Dashed ticks mark the band; orange bars are outside it.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="trades-title">
    <h3 id="trades-title" class="panel-title">Proposed trades</h3>
    {#if !showTrades}
      <p class="status" data-testid="no-trades">Every asset is inside its band: no rebalance needed.</p>
      <label class="check"><input type="checkbox" bind:checked={showAnyway} /> Show the full rebalance anyway</label>
    {:else}
      {#if mode === "full" && !needed}
        <label class="check"><input type="checkbox" bind:checked={showAnyway} /> Show the full rebalance anyway</label>
      {/if}
      {#if proposal.trades.length === 0}
        <p class="status" data-testid="no-trades">
          No trades: {mode === "cashflow" ? "no spare cash above the buffer buys a whole share of an underweight asset" : "every trade is under the minimum size"}.
        </p>
      {:else}
        <div class="table-wrap">
          <table data-testid="trades-table">
            <thead>
              <tr><th>Side</th><th>Asset</th><th class="num">Shares</th><th class="num">Close</th><th class="num">Value</th></tr>
            </thead>
            <tbody>
              {#each proposal.trades as t (t.ticker)}
                <tr>
                  <td class="side {t.side.toLowerCase()}">{t.side}</td>
                  <th scope="row">{t.ticker}</th>
                  <td class="num">{shares(t.shares)}</td>
                  <td class="num">{money(t.price)}</td>
                  <td class="num">{money(t.value)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
      <p class="status" data-testid="trade-summary">
        Bought {money(proposal.trades.filter((t) => t.side === "BUY").reduce((s, t) => s + t.value, 0))} · sold
        {money(proposal.trades.filter((t) => t.side === "SELL").reduce((s, t) => s + t.value, 0))} · turnover
        {weight(proposal.turnover)} · cash after {money(proposal.after.cash)}
        {#if proposal.skipped.length}
          · under the {money(minTrade).replace(".00", "")} minimum, skipped:
          {proposal.skipped.map((t) => `${t.side} ${t.shares} ${t.ticker}`).join(", ")}
        {/if}
      </p>

      <h4 class="sub-title">Weights after the trades</h4>
      <div class="table-wrap">
        <table data-testid="after-table">
          <thead>
            <tr>
              <th>Asset</th>
              <th class="num">Before</th>
              <th class="num">After</th>
              <th class="num">Target</th>
              <th class="num">Drift after</th>
            </tr>
          </thead>
          <tbody>
            {#each proposal.after.rows as r, i (r.ticker)}
              <tr class:breach={r.breach}>
                <th scope="row">{r.ticker}</th>
                <td class="num">{weight(before.rows[i].weight)}</td>
                <td class="num">{weight(r.weight)}</td>
                <td class="num">{weight(r.target)}</td>
                <td class="num">{signed(r.drift, 2, " pts")}</td>
              </tr>
            {/each}
            <tr>
              <th scope="row">Cash</th>
              <td class="num">{weight(before.cashWeight)}</td>
              <td class="num">{weight(proposal.after.cashWeight)}</td>
              <td class="num">{weight(proposal.after.cashTarget)}</td>
              <td class="num">{signed(proposal.after.cashWeight - proposal.after.cashTarget, 2, " pts")}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="note">
        <p>
          Trades are whole shares at the close, with no commissions or taxes. {mode === "full"
            ? "Full: every asset to target; sells round to the nearest share, buys round down, and buys are trimmed to keep the cash buffer."
            : "Cash-flow only: nothing is sold; cash above the buffer buys the underweight assets in proportion to their shortfall."}
        </p>
      </div>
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
  .sub-title {
    margin: 8px 0 0;
    font-weight: 600;
    font-size: 15px;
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
  .narrative .label {
    font-size: 15px;
    padding: 8px 12px;
    border-left: 3px solid var(--accent);
    background: #f5f6f8;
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
  select {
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
  .toggle[aria-pressed="true"] {
    background: #ffffff;
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .check {
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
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
  thead th {
    font-family: var(--sans);
    font-weight: 600;
    color: var(--muted);
  }
  tbody th {
    font-weight: 600;
    color: var(--ink);
  }
  tr.breach td,
  tr.breach th {
    background: #fdf1ea;
  }
  .bar-col {
    width: 30%;
    min-width: 140px;
  }
  .side.buy {
    color: #1a7f5a;
    font-weight: 600;
  }
  .side.sell {
    color: #c2410c;
    font-weight: 600;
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
</style>
