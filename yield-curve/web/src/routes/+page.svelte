<!-- Yield-curve starter: the Treasury curve on a recorded FedInvest date,
     as zero, par or 1-year forward rates, against the other recorded date,
     with the change in basis points and the security table. Every number
     comes from buildCurve / compareCurves ($lib/curve/build.ts), run in the
     browser on the server load's securities and prices. Styling follows the
     other MockRepos pages (ft-theme tokens, cards, mono toggles). -->
<script lang="ts">
  import CurveChart, { type Line } from "../components/CurveChart.svelte";
  import { buildCurve, compareCurves, type Curve } from "$lib/curve/build";
  import { dateLabel, formatBp, formatCoupon, formatPct, formatPrice } from "$lib/curve/format";
  import type { CurvePageData } from "$lib/curve/types";

  export let data: CurvePageData;

  type View = "zero" | "par" | "forward";
  const VIEWS: { id: View; label: string }[] = [
    { id: "zero", label: "Zero" },
    { id: "par", label: "Par" },
    { id: "forward", label: "1y forward" },
  ];

  let built: { curves: Curve[]; error?: string };
  $: built = (() => {
    if (data.error) return { curves: [], error: data.error };
    try {
      return { curves: data.dates.map((d) => buildCurve(data.securities, d)) };
    } catch (e) {
      return { curves: [], error: e instanceof Error ? e.message : String(e) };
    }
  })();
  $: curves = built.curves;

  let selected = 0;
  let view: View = "zero";
  let compare = true;
  let showAll = false;

  $: curve = curves[selected];
  $: other = curves.length > 1 ? curves[selected === 0 ? 1 : 0] : undefined;
  $: change = curve && other ? compareCurves(curve, other) : undefined;
  $: chartLines = curve
    ? ([
        { label: dateLabel(curve.date), points: curve.lines[view], color: "#1d4ed8" },
        ...(compare && other
          ? [{ label: dateLabel(other.date), points: other.lines[view], color: "#8a94a3", dashed: true }]
          : []),
      ] as Line[])
    : [];
  $: dots =
    curve && view !== "forward"
      ? curve.benchmarks.map((b) => ({ t: b.years, rate: b.ytm, label: `${b.benchmark} ${b.cusip}` }))
      : [];
  $: rows = curve ? (showAll ? curve.securities : curve.benchmarks) : [];
  $: viewLabel = VIEWS.find((v) => v.id === view)!.label.toLowerCase();
</script>

<svelte:head>
  <title>Treasury yield curve · Fintekkers starter</title>
</svelte:head>

<article class="card narrative" aria-labelledby="yc-title">
  <h2 id="yc-title" class="section-title">US Treasury yield curve</h2>
  <p>
    Built from FinTekkers' recorded FedInvest end-of-day prices: a yield for every
    bill, note and bond, then a zero curve bootstrapped from thirteen benchmarks
    (bills at 1–12 months, the newest 2- to 30-year issues), with par yields and
    1-year forward rates read off it.
  </p>

  <div class="controls">
    <div class="group" role="group" aria-label="Curve date">
      {#each curves as c, i}
        <button type="button" class="toggle" aria-pressed={i === selected} on:click={() => (selected = i)}
          >{dateLabel(c.date)}</button
        >
      {/each}
    </div>
    <div class="group" role="group" aria-label="Curve">
      {#each VIEWS as v}
        <button type="button" class="toggle" aria-pressed={v.id === view} on:click={() => (view = v.id)}
          >{v.label}</button
        >
      {/each}
    </div>
    {#if other}
      <label class="check"><input type="checkbox" bind:checked={compare} /> Show {dateLabel(other.date)}</label>
    {/if}
  </div>

  {#if built.error}
    <p class="status">Unavailable: {built.error}</p>
  {:else if curve}
    <p class="summary" data-testid="yc-summary">
      {dateLabel(curve.date)}: 2Y {formatPct(curve.tenors[3].par)} · 10Y {formatPct(curve.tenors[7].par)} · 30Y
      {formatPct(curve.tenors[9].par)} par
      {#if change}
        · 10Y {formatBp(change.tenors[7].par)} bp since {dateLabel(change.from)}
      {/if}
    </p>
  {/if}
</article>

{#if curve}
  <section class="card block" aria-labelledby="chart-title">
    <h3 id="chart-title" class="panel-title">
      {VIEWS.find((v) => v.id === view)?.label} curve{view === "forward" ? " (1-year rate starting at t)" : ""}
    </h3>
    <CurveChart
      lines={chartLines}
      {dots}
      label="Treasury {viewLabel} curve on {dateLabel(curve.date)}"
      xTitle={view === "forward" ? "Forward start (years)" : "Years to maturity"}
    />
    <div class="table-wrap">
      <table data-testid="tenor-table">
        <thead>
          <tr>
            <th>Tenor</th>
            <th class="num">Zero</th>
            <th class="num">Par</th>
            <th class="num">1y fwd</th>
            <th class="num">Yield (interp.)</th>
            {#if change}<th class="num">{viewLabel} Δ bp</th>{/if}
          </tr>
        </thead>
        <tbody>
          {#each curve.tenors as t, i (t.label)}
            <tr>
              <td>{t.label}</td>
              <td class="num">{formatPct(t.zero)}</td>
              <td class="num">{formatPct(t.par)}</td>
              <td class="num">{formatPct(t.forward)}</td>
              <td class="num">{formatPct(t.yield)}</td>
              {#if change}<td class="num">{formatBp(change.tenors[i][view])}</td>{/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Rates are semiannually compounded; time is actual days / 365 from the price date.
        Zero rates are linear between benchmark maturities and flat beyond them. Δ is
        {dateLabel(curve.date)} minus {other ? dateLabel(other.date) : "the other date"}.
      </p>
    </div>
  </section>

  <section class="card block" aria-labelledby="sec-title">
    <h3 id="sec-title" class="panel-title">
      {showAll ? `All ${curve.securities.length} priced securities` : `The ${curve.benchmarks.length} benchmarks`}
    </h3>
    <label class="check"><input type="checkbox" bind:checked={showAll} /> Show every priced bill, note and bond</label>
    <div class="table-wrap">
      <table data-testid="security-table">
        <thead>
          <tr>
            <th>Bench.</th>
            <th>CUSIP</th>
            <th>Type</th>
            <th class="num">Coupon</th>
            <th>Maturity</th>
            <th class="num">Clean</th>
            <th class="num">Accrued</th>
            <th class="num">Dirty</th>
            <th class="num">Yield</th>
            <th class="num">Disc. rate</th>
            {#if change}<th class="num">Δ bp</th>{/if}
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.uuid)}
            <tr class:bench={showAll && r.benchmark}>
              <td>{r.benchmark ?? ""}</td>
              <td>{r.cusip}</td>
              <td>{r.kind}</td>
              <td class="num">{formatCoupon(r.coupon)}</td>
              <td>{r.maturityDate}</td>
              <td class="num">{formatPrice(r.clean)}</td>
              <td class="num">{r.accrued.toFixed(6)}</td>
              <td class="num">{r.dirty.toFixed(6)}</td>
              <td class="num">{formatPct(r.ytm)}</td>
              <td class="num">{r.discount !== undefined ? formatPct(r.discount) : ""}</td>
              {#if change}<td class="num">{formatBp(change.securities[r.uuid])}</td>{/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="note">
      <p>
        Yield: street convention for notes and bonds, bond-equivalent for bills (disc. rate is
        the bills' bank discount quote). Settlement is the price date. FedInvest's placeholder
        price of exactly 100 for a just-listed security is skipped.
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
    align-items: center;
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
  .check {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    color: var(--muted);
  }
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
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
  tr.bench td {
    background: #eef3ff;
    font-weight: 600;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
