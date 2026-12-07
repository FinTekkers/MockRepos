<!-- Options pricer starter: Black-Scholes-Merton prices and greeks for a
     European call and put, implied volatility from a market price, the
     put-call parity check, and a payoff chart for a single option or a
     simple strategy. The server load (+page.server.ts) brings the default
     spot (latest recorded SPY close) and rate (latest SOFR fixing); every
     number here comes from $lib/options/bs and $lib/options/strategy,
     recomputed in the browser as the inputs change. Styling follows the
     other MockRepos pages (ft-theme tokens, cards, mono toggles). -->
<script lang="ts">
  import PlotlyChart from "../components/PlotlyChart.svelte";
  import { d1d2, greeks, impliedVol, parity, perUnit, type Inputs, type OptionType } from "$lib/options/bs";
  import { STRATEGIES, buildStrategy, summarize, type StrategyKind } from "$lib/options/strategy";
  import { payoffSpec } from "$lib/options/charts";
  import { dateLabel, num, pct } from "$lib/options/format";
  import type { MarketDefaults } from "$lib/server/defaults";

  export let data: MarketDefaults;

  const round = (x: number, step: number) => Math.round(x / step) * step;
  const defaults = () => ({
    spot: data.spot.price,
    strike: round(data.spot.price, 5),
    days: 30,
    volPct: 20,
    ratePct: Number((data.sofr.continuous * 100).toFixed(4)),
    divPct: 0,
  });
  let f = defaults();

  $: market = {
    spot: f.spot,
    strike: f.strike,
    T: f.days / 365,
    r: f.ratePct / 100,
    q: f.divPct / 100,
    sigma: f.volPct / 100,
  } satisfies Inputs;

  type Priced = { ok: true; call: ReturnType<typeof greeks>; put: ReturnType<typeof greeks>; d1: number; d2: number } | { ok: false; error: string };
  function priceBoth(m: Inputs): Priced {
    try {
      return { ok: true, call: perUnit(greeks("call", m)), put: perUnit(greeks("put", m)), ...d1d2(m) };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  $: priced = priceBoth(market);
  $: modelParity = priced.ok ? parity(priced.call.price, priced.put.price, market) : null;

  // Implied vol: market prices default to the model prices, rounded to cents.
  let quoteCall: number | null = null;
  let quotePut: number | null = null;
  $: callQuote = quoteCall ?? (priced.ok ? Number(priced.call.price.toFixed(2)) : NaN);
  $: putQuote = quotePut ?? (priced.ok ? Number(priced.put.price.toFixed(2)) : NaN);
  $: ivCall = impliedVol("call", callQuote, market);
  $: ivPut = impliedVol("put", putQuote, market);
  $: quoteParity = parity(callQuote, putQuote, market);

  // Strategy.
  let kind: StrategyKind = "straddle";
  let k1 = f.strike;
  let k2 = round(f.strike * 1.05, 5);
  $: twoStrikes = STRATEGIES.find((s) => s.kind === kind)?.strikes === 2;
  $: legs = priced.ok && k1 > 0 && k2 > 0 ? buildStrategy(kind, k1, twoStrikes ? k2 : k1, market) : [];
  $: summary = legs.length ? summarize(legs) : null;

  function reset(): void {
    f = defaults();
    quoteCall = quotePut = null;
    k1 = f.strike;
    k2 = round(f.strike * 1.05, 5);
  }

  const rows: { key: keyof ReturnType<typeof greeks>; label: string; digits: number }[] = [
    { key: "price", label: "Price", digits: 4 },
    { key: "delta", label: "Delta", digits: 4 },
    { key: "gamma", label: "Gamma", digits: 5 },
    { key: "vega", label: "Vega (per vol point)", digits: 4 },
    { key: "theta", label: "Theta (per calendar day)", digits: 4 },
    { key: "rho", label: "Rho (per 1% rate)", digits: 4 },
  ];
  const TYPES: OptionType[] = ["call", "put"];
</script>

<svelte:head>
  <title>Options pricer · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="op-title">
  <h2 id="op-title" class="section-title">Options pricer</h2>
  <p>
    Black-Scholes-Merton prices and greeks for a European call and put on an asset with a continuous
    dividend yield, implied volatility from a market price, and the payoff of a single option or a
    simple strategy at expiry. The spot defaults to SPY's last recorded close
    ({num(data.spot.price, 2)} on {dateLabel(data.spot.asOf)}) and the rate to the SOFR fixing of
    {dateLabel(data.sofr.asOf)} ({num(data.sofr.percent, 2)}%, shown continuously compounded). Strike,
    expiry, volatility and dividend yield are <strong>inputs</strong>: their defaults are illustrative.
  </p>

  <form class="inputs" on:submit|preventDefault>
    <label>Spot <input type="number" step="any" bind:value={f.spot} /></label>
    <label>Strike <input type="number" step="any" bind:value={f.strike} /></label>
    <label>Days to expiry <input type="number" step="1" bind:value={f.days} /></label>
    <label>Volatility % <input type="number" step="any" bind:value={f.volPct} /></label>
    <label>Rate % (cont.) <input type="number" step="any" bind:value={f.ratePct} /></label>
    <label>Dividend yield % <input type="number" step="any" bind:value={f.divPct} /></label>
    <button type="button" class="toggle solo" on:click={reset}>Reset</button>
  </form>
  <p class="status">
    T = days / 365 = {num(market.T, 4)} years. Rate default: SOFR {num(data.sofr.percent, 2)}% (ACT/360) →
    365·ln(1 + s/360) = {num(data.sofr.continuous * 100, 4)}%.
  </p>
</article>

{#if priced.ok}
  <section class="card block" aria-labelledby="greeks-title">
    <h3 id="greeks-title" class="panel-title">Price and greeks</h3>
    <div class="table-wrap">
      <table data-testid="greeks-table">
        <thead>
          <tr><th>Per share</th><th class="num">Call</th><th class="num">Put</th></tr>
        </thead>
        <tbody>
          {#each rows as r}
            <tr>
              <td>{r.label}</td>
              <td class="num">{num(priced.call[r.key], r.digits)}</td>
              <td class="num">{num(priced.put[r.key], r.digits)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        d1 = {num(priced.d1, 4)}, d2 = {num(priced.d2, 4)}. Vega is per 1 point of volatility, rho per
        1% of rate, theta per calendar day (the annual figure / 365). One listed contract is usually 100
        shares.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="parity-title">
    <h3 id="parity-title" class="panel-title">Implied volatility and put-call parity</h3>
    <div class="inputs">
      <label>Market call price <input type="number" step="any" value={callQuote} on:input={(e) => (quoteCall = e.currentTarget.valueAsNumber)} /></label>
      <label>Market put price <input type="number" step="any" value={putQuote} on:input={(e) => (quotePut = e.currentTarget.valueAsNumber)} /></label>
    </div>
    <div class="table-wrap">
      <table data-testid="iv-table">
        <thead>
          <tr><th></th><th class="num">Call</th><th class="num">Put</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>Implied volatility</td>
            {#each [ivCall, ivPut] as iv}
              <td class="num">{iv.ok ? pct(iv.sigma, 3) : "—"}</td>
            {/each}
          </tr>
          <tr>
            <td>Solver</td>
            {#each [ivCall, ivPut] as iv}
              <td class="num">{iv.ok ? `${iv.method}, ${iv.iterations} steps` : iv.error}</td>
            {/each}
          </tr>
        </tbody>
      </table>
    </div>
    {#if modelParity}
      <div class="table-wrap">
        <table data-testid="parity-table">
          <thead>
            <tr><th>Parity: C − P = S·e^(−qT) − K·e^(−rT)</th><th class="num">C − P</th><th class="num">S·e^(−qT) − K·e^(−rT)</th><th class="num">Gap</th></tr>
          </thead>
          <tbody>
            <tr>
              <td>Model prices</td>
              <td class="num">{num(modelParity.lhs, 4)}</td>
              <td class="num">{num(modelParity.rhs, 4)}</td>
              <td class="num">{num(modelParity.gap, 6)}</td>
            </tr>
            <tr>
              <td>Market prices above</td>
              <td class="num">{num(quoteParity.lhs, 4)}</td>
              <td class="num">{num(quoteParity.rhs, 4)}</td>
              <td class="num">{num(quoteParity.gap, 4)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    {/if}
    <div class="note">
      <p>
        The market prices start at the model prices, rounded to cents; type real quotes to back out
        their volatility. Newton's method on vega, falling back to bisection when a step leaves the
        bracket or vega is near zero. A non-zero market parity gap means the two quotes imply different
        forwards (or different volatilities, if they also differ above).
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="payoff-title">
    <h3 id="payoff-title" class="panel-title">Payoff and P&amp;L at expiry</h3>
    <div class="inputs">
      <div class="group" role="group" aria-label="Strategy">
        {#each STRATEGIES as s}
          <button type="button" class="toggle" aria-pressed={s.kind === kind} on:click={() => (kind = s.kind)}>{s.label}</button>
        {/each}
      </div>
      <label>{twoStrikes ? "Lower strike" : "Strike"} <input type="number" step="any" bind:value={k1} /></label>
      {#if twoStrikes}<label>Upper strike <input type="number" step="any" bind:value={k2} /></label>{/if}
    </div>
    {#if summary}
      <div class="table-wrap">
        <table data-testid="legs-table">
          <thead>
            <tr><th>Leg</th><th class="num">Strike</th><th class="num">Quantity</th><th class="num">Premium</th></tr>
          </thead>
          <tbody>
            {#each legs as l}
              <tr>
                <td>{l.quantity > 0 ? "Long" : "Short"} {l.type}</td>
                <td class="num">{num(l.strike, 2)}</td>
                <td class="num">{l.quantity}</td>
                <td class="num">{num(l.premium, 4)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="status" data-testid="strategy-summary">
        Net premium {summary.netPremium >= 0 ? "paid" : "received"} {num(Math.abs(summary.netPremium), 4)} ·
        breakeven{summary.breakevens.length === 1 ? "" : "s"} {summary.breakevens.map((b) => num(b, 2)).join(" and ") || "none"} ·
        max profit {summary.maxProfit === null ? "unlimited" : num(summary.maxProfit, 4)} ·
        max loss {summary.maxLoss === null ? "unlimited" : num(summary.maxLoss, 4)}
      </p>
      <PlotlyChart
        spec={payoffSpec(legs, market)}
        label="P&L per share at expiry and today against the underlying price, with strikes and spot marked"
        testid="payoff-chart"
        height={360}
      />
      <div class="note">
        <p>
          Per share, premiums from the model at the inputs above. The dashed line is the model P&amp;L
          today if only the spot moved. Premium financing is ignored.
        </p>
      </div>
    {/if}
  </section>
{:else}
  <p class="status">Cannot price: {priced.error}.</p>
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
  .inputs {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px 16px;
    margin: 0;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
  }
  input {
    width: 13ch;
    padding: 6px 8px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    text-align: right;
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
  .toggle.solo {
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
</style>
