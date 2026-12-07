<!-- The monitor: one row per limit with its worst subject's utilisation as
     a bar (the warn level marked), BREACH rows red and WARN rows amber. -->
<script lang="ts">
  import type { LimitStatus } from "$lib/risk/limits";
  import { limitValue, pct } from "$lib/risk/format";

  export let limits: LimitStatus[];
  export let warnAt: number;
  export let title = "Limits";
  export let note = "";

  $: titleId = `limits-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const width = (u: number) => `${Math.min(100, Math.max(0, u * 100))}%`;
</script>

<section class="card" aria-labelledby={titleId}>
  <div class="card-top">
    <h2 id={titleId}>{title}</h2>
    <span class="note">{note || `Warn from ${pct(warnAt)} of the limit; breach above it`}</span>
  </div>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th scope="col">Limit</th>
          <th scope="col">Worst</th>
          <th scope="col" class="num">Value</th>
          <th scope="col" class="num">Max</th>
          <th scope="col">Utilisation</th>
          <th scope="col">Status</th>
        </tr>
      </thead>
      <tbody>
        {#each limits as l (l.limit.id)}
          <tr class={l.status.toLowerCase()} data-limit={l.limit.id} data-status={l.status}>
            <td>{l.limit.label}</td>
            <td class="muted">{l.worst.subject}</td>
            <td class="num">{limitValue(l.limit.kind, l.worst.value)}</td>
            <td class="num">{limitValue(l.limit.kind, l.limit.max)}</td>
            <td>
              <div class="bar" title={pct(l.worst.utilisation)}>
                <span class="fill {l.status}" style:width={width(l.worst.utilisation)}></span>
                <span class="warn-mark" style:left={width(l.limit.warnAt ?? warnAt)}></span>
              </div>
              <span class="util">{pct(l.worst.utilisation)}</span>
            </td>
            <td><span class="badge {l.status}">{l.status}</span></td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</section>

<style>
  td:nth-child(5) {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 180px;
  }
  .bar {
    position: relative;
    flex: 1;
    height: 10px;
    border-radius: 5px;
    background: #eef0f3;
    overflow: hidden;
  }
  .fill {
    position: absolute;
    inset: 0 auto 0 0;
    border-radius: 5px;
  }
  .fill.OK {
    background: var(--ok);
  }
  .fill.WARN {
    background: #f59e0b;
  }
  .fill.BREACH {
    background: var(--breach);
  }
  .warn-mark {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: var(--ink);
    opacity: 0.35;
  }
  .util {
    min-width: 56px;
    text-align: right;
  }
</style>
