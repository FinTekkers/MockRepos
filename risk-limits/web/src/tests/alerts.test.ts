// The alert log (web/src/lib/server/alerts.ts): in memory, newest first,
// and appended to <outbox>/alerts.jsonl; each breach logged once.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { ALERTS_FILE, createAlertLog } from "$lib/server/alerts";
import { monitor } from "$lib/risk/limits";
import { applyTrade } from "$lib/risk/book";
import { LIMITS, ROWS } from "./fixtures/book";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "risk-outbox-"));
  dirs.push(d);
  return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const at = () => new Date("2026-12-02T15:00:00Z");
const lines = (dir: string) =>
  readFileSync(join(dir, ALERTS_FILE), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

describe("alert log", () => {
  test("append keeps newest first and writes one JSON line each", () => {
    const dir = tmp();
    const log = createAlertLog(() => dir, at);
    log.append({ kind: "TRADE_REJECTED", reason: "first" });
    log.append({ kind: "TRADE_REJECTED", reason: "second", trade: { securityId: "x", side: "BUY", quantity: 5 } });
    expect(log.list().map((a) => a.reason)).toEqual(["second", "first"]);
    expect(lines(dir)).toEqual([
      { at: "2026-12-02T15:00:00.000Z", kind: "TRADE_REJECTED", reason: "first" },
      {
        at: "2026-12-02T15:00:00.000Z",
        kind: "TRADE_REJECTED",
        reason: "second",
        trade: { securityId: "x", side: "BUY", quantity: 5 },
      },
    ]);
  });

  test('OUTBOX "off" keeps the log in memory only', () => {
    const log = createAlertLog(() => "off", at);
    log.append({ kind: "LIMIT_BREACHED", reason: "r" });
    expect(log.list()).toHaveLength(1);
  });

  test("noteBreaches logs each breached subject once, again after it recovers", () => {
    const dir = tmp();
    const log = createAlertLog(() => dir, at);
    const breached = monitor(ROWS, LIMITS); // BOND1 over its DV01 limit
    expect(log.noteBreaches(breached).map((a) => [a.limitId, a.subject, a.reason])).toEqual([
      ["per-sec", "BOND1", "DV01 per security (BOND1): 500 vs max 400 (125.0%)"],
    ]);
    expect(log.noteBreaches(breached)).toEqual([]);
    const recovered = monitor(applyTrade(ROWS, { securityId: "id-BOND1", side: "SELL", quantity: 200_000 }), LIMITS);
    expect(log.noteBreaches(recovered)).toEqual([]);
    expect(log.noteBreaches(breached)).toHaveLength(1);
    expect(lines(dir).map((a) => a.kind)).toEqual(["LIMIT_BREACHED", "LIMIT_BREACHED"]);
  });
});
