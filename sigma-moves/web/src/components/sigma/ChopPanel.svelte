<!-- /free/sigma-moves (US-367): "How choppy is the market?" For each week,
     how many of the trailing 13 had an SPY move of 2.5% or more, drawn by
     Plotly (PlotlyChart, US-337) as bars with bear markets shaded and the
     current streak highlighted. The server sends the per-week values
     ($lib/server/free-chop). US-369: the panel's own 1Y / 5Y / All switch
     (default All, kept in ?chop=) only picks the weeks drawn; the sigma
     chart's range does not drive it. The Latest line and the three cards
     read the full series, so they stay the same in every range. No chop
     maths here. -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import PlotlyChart from "../PlotlyChart.svelte";
  import { chopSpec } from "$lib/free/charts";
  import { dateLabel } from "$lib/free/etf";
  import { SIGMA_BASIS, SIGMA_RANGES, type SigmaRange } from "$lib/free/sigma";
  import {
    BEAR_FALL,
    BEAR_FALL_LABEL,
    CHOP_EPS,
    CHOP_INTRO,
    CHOP_METHOD_BEAR,
    CHOP_METHOD_THRESHOLD,
    CHOP_METHOD_WEEKLY,
    CHOP_METHOD_WINDOW,
    CHOP_THRESHOLD_LABEL,
    CHOP_TITLE,
    CHOP_WINDOW,
    DEFAULT_CHOP_RANGE,
    chopRangeParam,
    chopSummary,
    latestLabel,
    moveLabel,
    parseChopRange,
    weeksInRange,
    weeksLabel,
    type ChopSection,
  } from "$lib/free/chop";

  export let chop: ChopSection;

  $: range = parseChopRange($page.url.searchParams.get("chop"));

  $: all = chop.ok ? chop.data.weeks : [];
  $: weeks = weeksInRange(all, range);
  $: summary = chopSummary(all);
  $: spec = weeks.length ? chopSpec(weeks) : null;
  $: label = weeks.length
    ? `SPY weeks with a ${CHOP_THRESHOLD_LABEL}+ move of the trailing ${CHOP_WINDOW}, ${range}: ${dateLabel(
        weeks[0][0]
      )} to ${dateLabel(weeks[weeks.length - 1][0])}, latest ${
        weeks[weeks.length - 1][1]
      } of ${CHOP_WINDOW}`
    : "";
  $: now = chop.ok ? chop.data.now : null;
  $: fallLabel = now ? `${(now.fall * 100).toFixed(1)}%` : "";
  $: inBear = now ? now.fall >= BEAR_FALL - CHOP_EPS : false;

  /** The default range drops the parameter; 1Y and 5Y set it. */
  function chooseRange(next: SigmaRange): void {
    const url = new URL($page.url);
    if (next === DEFAULT_CHOP_RANGE) url.searchParams.delete("chop");
    else url.searchParams.set("chop", chopRangeParam(next));
    goto(`${url.pathname}${url.search}`, {
      keepFocus: true,
      noScroll: true,
      replaceState: true,
    });
  }
</script>

<section aria-labelledby="chop-title" class="panel" data-testid="chop-panel">
  <div class="head">
    <h2 id="chop-title" class="panel-title">{CHOP_TITLE}</h2>
    <div class="group" role="group" aria-label="Chop range">
      {#each SIGMA_RANGES as r}
        <button
          type="button"
          class="toggle"
          aria-pressed={r === range}
          on:click={() => chooseRange(r)}>{r}</button
        >
      {/each}
    </div>
  </div>
  <p class="intro">{CHOP_INTRO}</p>
  {#if !chop.ok}
    <p class="status">{chop.message}</p>
  {:else if spec && summary.latest}
    <p class="summary" data-testid="chop-latest">
      {latestLabel(summary.latest)}
    </p>
    <PlotlyChart {spec} {label} testid="chop-spy-plot" />
    <p class="caption">
      Weekly, {dateLabel(weeks[0][0])} to {dateLabel(
        weeks[weeks.length - 1][0]
      )}.
      <span class="key"
        ><span class="swatch streak" aria-hidden="true" />Current streak</span
      >
      <span class="key"
        ><span class="swatch bear" aria-hidden="true" />Bear market</span
      >
    </p>

    <ul class="cards" data-testid="chop-cards">
      <li class="stat" data-testid="chop-card-streak">
        <h3 class="stat-title">Current streak</h3>
        {#if summary.streak.length}
          <p class="stat-value">{weeksLabel(summary.streak.length)}</p>
          <p class="stat-note">
            {summary.streak.map((w) => moveLabel(w[3])).join(", ")}
          </p>
        {:else}
          <p class="stat-value">No current streak</p>
          <p class="stat-note">
            The latest week moved less than {CHOP_THRESHOLD_LABEL}.
          </p>
        {/if}
      </li>
      <li class="stat" data-testid="chop-card-peak">
        <h3 class="stat-title">2022 peak</h3>
        {#if summary.peak2022}
          <p class="stat-value">
            {summary.peak2022[1]} of {CHOP_WINDOW} weeks
          </p>
          <p class="stat-note">
            Week ending {dateLabel(summary.peak2022[0])}.
          </p>
        {:else}
          <p class="stat-value">No 2022 weeks</p>
          <p class="stat-note">The stored series has no week in 2022.</p>
        {/if}
      </li>
      <li class="stat" data-testid="chop-card-bear">
        <h3 class="stat-title">Now vs the {BEAR_FALL_LABEL} bear threshold</h3>
        {#if now}
          <p class="stat-value">{fallLabel} below the high</p>
          <p class="stat-note">
            {#if now.fall === 0}
              At a high on {dateLabel(now.high)}.
            {:else if inBear}
              In a bear market: the high was {dateLabel(now.high)}.
            {:else}
              The high was {dateLabel(now.high)}; a bear market is a {BEAR_FALL_LABEL}
              fall.
            {/if}
          </p>
        {/if}
      </li>
    </ul>
  {/if}

  <div class="note" data-testid="chop-note">
    <h3 class="note-title">How this panel is counted</h3>
    <p>{CHOP_METHOD_THRESHOLD}</p>
    <p>{CHOP_METHOD_WINDOW}</p>
    <p>{CHOP_METHOD_WEEKLY}</p>
    <p>{CHOP_METHOD_BEAR}</p>
    <p>{SIGMA_BASIS}</p>
  </div>
</section>

<style>
  .panel {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 24px;
  }
  /* The sigma chart's range buttons (+page.svelte .group / .toggle) */
  .group {
    display: inline-flex;
    flex-wrap: wrap;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .toggle {
    min-width: 56px;
    padding: 8px 14px;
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
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
    overflow-wrap: anywhere;
  }
  .intro {
    margin: 0;
    max-width: 72ch;
    font-size: 15px;
    line-height: 1.6;
    color: #33404f;
  }
  .summary {
    margin: 0;
    font-family: var(--mono);
    font-size: clamp(15px, 2.6vw, 18px);
    font-weight: 500;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .status,
  .caption {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
  .status {
    font-family: var(--mono);
    overflow-wrap: anywhere;
  }
  .key {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: 12px;
    white-space: nowrap;
  }
  .swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 2px;
  }
  /* charts.ts CHOP_STREAK_COLOR and BEAR_FILL */
  .swatch.streak {
    background: #e8a33d;
  }
  .swatch.bear {
    background: rgba(74, 85, 101, 0.14);
    border: 1px solid var(--line);
  }
  .cards {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 12px;
  }
  .stat {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .stat-title {
    margin: 0;
    font-weight: 600;
    font-size: 14px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .stat-value {
    margin: 0;
    font-family: var(--mono);
    font-size: 20px;
    font-weight: 600;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .stat-note {
    margin: 0;
    font-family: var(--mono);
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .note {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border-top: 1px solid var(--line);
    padding-top: 14px;
  }
  .note-title {
    margin: 0;
    font-weight: 600;
    font-size: 15px;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
</style>
