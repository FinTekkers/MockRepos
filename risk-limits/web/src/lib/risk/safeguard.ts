/**
 * The safeguard: a pre-trade check. `checkTrade` recomputes every limit as
 * if the proposed trade were done and REJECTS it when, for any limit and
 * subject, the trade
 * - creates a breach (the subject was OK or WARN and would be BREACH), or
 * - worsens a breach (the subject was BREACH and its value would grow).
 * A trade that reduces a breached exposure (the value falls, even if it is
 * still over the limit) is allowed, as is any trade that stays within the
 * limits. Each rejection carries one reason per offending subject.
 *
 * It only decides. It books nothing (this project is read-only against the
 * ledger); the server action logs rejections to the alert log.
 *
 * Extend here: soft limits that need an override with a reason, per-trader
 * limits, or a hard cap on trade size.
 */
import { applyTrade, type BookRow, type Trade } from "./book";
import { monitor, type LimitCheck, type LimitsConfig, type LimitStatus } from "./limits";

export interface TradeDecision {
  accepted: boolean;
  trade: Trade;
  /** Why it was rejected; empty when accepted. */
  reasons: string[];
  before: LimitStatus[];
  after: LimitStatus[];
}

/** Values within this of each other count as unchanged (float noise). */
const EPSILON = 1e-9;

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

export function describeCheck(label: string, c: LimitCheck): string {
  const subject = c.subject === "Portfolio" ? "" : ` (${c.subject})`;
  return `${label}${subject}: ${fmt(c.value)} vs max ${fmt(c.max)} (${(c.utilisation * 100).toFixed(1)}%)`;
}

export function checkTrade(rows: BookRow[], config: LimitsConfig, trade: Trade): TradeDecision {
  const before = monitor(rows, config);
  const after = monitor(applyTrade(rows, trade), config);
  const reasons: string[] = [];
  after.forEach((limitAfter, i) => {
    const prior = new Map(before[i].checks.map((c) => [c.subject, c]));
    for (const c of limitAfter.checks) {
      if (c.status !== "BREACH") continue;
      const was = prior.get(c.subject);
      const label = limitAfter.limit.label;
      if (!was || was.status !== "BREACH") {
        reasons.push(`Creates a breach of ${describeCheck(label, c)}`);
      } else if (c.value > was.value + EPSILON * Math.max(1, Math.abs(was.value))) {
        reasons.push(`Worsens a breach of ${describeCheck(label, c)}, up from ${fmt(was.value)}`);
      }
    }
  });
  return { accepted: reasons.length === 0, trade, reasons, before, after };
}
