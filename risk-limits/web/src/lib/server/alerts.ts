/**
 * The alert log: every trade the safeguard rejects and every limit breach
 * the monitor sees, with the reason. Kept in memory (newest first, the page
 * shows it) and appended to an outbox file, one JSON object per line, the
 * way request/ writes its mails to an outbox instead of sending them.
 *
 *   OUTBOX_DIR  where alerts.jsonl goes (default: the project's outbox/);
 *               "off" keeps the log in memory only.
 *
 * Extend here: send the alert somewhere people will see it (mail, chat, a
 * ticket), with the same record.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Trade } from "../risk/book";
import type { LimitStatus } from "../risk/limits";
import { describeCheck } from "../risk/safeguard";

export type AlertKind = "TRADE_REJECTED" | "LIMIT_BREACHED";

export interface Alert {
  /** ISO time. */
  at: string;
  kind: AlertKind;
  reason: string;
  limitId?: string;
  subject?: string;
  trade?: Trade & { cusip?: string };
}

export function outboxDir(): string {
  const env = process.env.OUTBOX_DIR?.trim();
  if (env) return env;
  return fileURLToPath(new URL("../../../../outbox/", import.meta.url));
}

export const ALERTS_FILE = "alerts.jsonl";
/** The in-memory log keeps the newest this many. */
export const MAX_ALERTS = 200;

export function createAlertLog(dir: () => string = outboxDir, now: () => Date = () => new Date()) {
  const entries: Alert[] = [];
  /** limitId|subject of each breach already logged. */
  const breached = new Set<string>();

  function append(alert: Omit<Alert, "at">): Alert {
    const entry: Alert = { at: now().toISOString(), ...alert };
    entries.unshift(entry);
    entries.length = Math.min(entries.length, MAX_ALERTS);
    const out = dir();
    if (out !== "off") {
      mkdirSync(out, { recursive: true });
      appendFileSync(join(out, ALERTS_FILE), JSON.stringify(entry) + "\n");
    }
    return entry;
  }

  return {
    append,
    list: (): Alert[] => entries.slice(),
    /** Logs each subject newly in BREACH once; a subject that recovers and
     * breaches again is logged again. Returns the new alerts. */
    noteBreaches(statuses: LimitStatus[]): Alert[] {
      const now = new Set<string>();
      const added: Alert[] = [];
      for (const s of statuses) {
        for (const c of s.checks) {
          if (c.status !== "BREACH") continue;
          const key = `${c.limitId}|${c.subject}`;
          now.add(key);
          if (breached.has(key)) continue;
          added.push(
            append({ kind: "LIMIT_BREACHED", limitId: c.limitId, subject: c.subject, reason: describeCheck(s.limit.label, c) })
          );
        }
      }
      breached.clear();
      now.forEach((k) => breached.add(k));
      return added;
    },
    clear() {
      entries.length = 0;
      breached.clear();
    },
  };
}

export type AlertLog = ReturnType<typeof createAlertLog>;

/** The server's log (one per process). */
export const alertLog: AlertLog = createAlertLog();
