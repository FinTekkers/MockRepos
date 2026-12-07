// The safeguard: checkTrade rejects a trade that creates or worsens a
// breach and allows the rest (web/src/lib/risk/safeguard.ts), over the
// linear what-if book (applyTrade, parseTrade in web/src/lib/risk/book.ts).
import { describe, expect, test } from "vitest";
import { applyTrade, parseTrade } from "$lib/risk/book";
import { checkTrade } from "$lib/risk/safeguard";
import { LIMITS, ROWS, UNVALUED } from "./fixtures/book";

const trade = (cusip: string, side: "BUY" | "SELL", quantity: number) => ({
  securityId: `id-${cusip}`,
  side,
  quantity,
});

describe("applyTrade", () => {
  test("scales DV01 and market value linearly by face; duration unchanged", () => {
    const after = applyTrade(ROWS, trade("NOTE1", "BUY", 200_000));
    const note = after.find((r) => r.cusip === "NOTE1")!;
    expect(note).toMatchObject({ quantity: 600_000, marketValue: 600_000, dv01: 450, modifiedDuration: 7.5 });
    expect(after.filter((r) => r.cusip !== "NOTE1")).toEqual(ROWS.filter((r) => r.cusip !== "NOTE1"));
  });

  test("a sell past zero goes short", () => {
    const bill = applyTrade(ROWS, trade("BILL1", "SELL", 300_000)).find((r) => r.cusip === "BILL1")!;
    expect(bill).toMatchObject({ quantity: -200_000, dv01: -200 });
  });
});

describe("checkTrade", () => {
  test("within limits → accepted", () => {
    // BILL1 DV01 100 → 150; total 950 (WARN, not over); bills 15%.
    const d = checkTrade(ROWS, LIMITS, trade("BILL1", "BUY", 50_000));
    expect(d.accepted).toBe(true);
    expect(d.reasons).toEqual([]);
  });

  test("creates a breach → rejected, with the reason", () => {
    // NOTE1 DV01 300 → 450 > 400; total 1,050 > 1,000.
    const d = checkTrade(ROWS, LIMITS, trade("NOTE1", "BUY", 200_000));
    expect(d.accepted).toBe(false);
    expect(d.reasons).toEqual([
      "Creates a breach of Portfolio DV01: 1,050 vs max 1,000 (105.0%)",
      "Creates a breach of DV01 per security (NOTE1): 450 vs max 400 (112.5%)",
    ]);
  });

  test("worsens a breach → rejected", () => {
    // BOND1 is already over (500 > 400); 10k more face adds 10 DV01.
    const d = checkTrade(ROWS, LIMITS, trade("BOND1", "BUY", 10_000));
    expect(d.accepted).toBe(false);
    expect(d.reasons).toEqual([
      "Worsens a breach of DV01 per security (BOND1): 510 vs max 400 (127.5%), up from 500",
    ]);
  });

  test("reduces a breached exposure → accepted, even while still over", () => {
    // BOND1 500 → 450: still a breach, but smaller.
    const d = checkTrade(ROWS, LIMITS, trade("BOND1", "SELL", 50_000));
    expect(d.accepted).toBe(true);
    const perSec = d.after.find((s) => s.limit.id === "per-sec")!;
    expect(perSec.status).toBe("BREACH");
    expect(perSec.worst.value).toBe(450);
  });

  test("reduces a breach back within the limit → accepted", () => {
    const d = checkTrade(ROWS, LIMITS, trade("BOND1", "SELL", 200_000));
    expect(d.accepted).toBe(true);
    // BOND1 500 → 300, as NOTE1: 75% each.
    expect(d.after.find((s) => s.limit.id === "per-sec")!.status).toBe("OK");
  });

  test("a concentration breach in another group counts", () => {
    // Bills 100k → 1.1M of 2M gross: 55%, under 60%. 1.5M → 1.5M of 2.4M = 62.5% → breach.
    const ok = checkTrade(ROWS, { ...LIMITS, limits: [LIMITS.limits[2]] }, trade("BILL1", "BUY", 1_000_000));
    expect(ok.accepted).toBe(true);
    const no = checkTrade(ROWS, { ...LIMITS, limits: [LIMITS.limits[2]] }, trade("BILL1", "BUY", 1_400_000));
    expect(no.accepted).toBe(false);
    expect(no.reasons[0]).toMatch(/^Creates a breach of Concentration by product type \(TBILL\): 62\.5 vs max 60/);
  });

  test("before and after are the monitor on the book and on the what-if book", () => {
    const d = checkTrade(ROWS, LIMITS, trade("BILL1", "BUY", 50_000));
    expect(d.before.map((s) => s.status)).toEqual(["WARN", "BREACH", "WARN", "OK"]);
    expect(d.after.find((s) => s.limit.id === "total")!.worst.value).toBe(950);
  });
});

describe("parseTrade", () => {
  const rows = [...ROWS, UNVALUED];
  test("reads the form's values", () => {
    expect(parseTrade(rows, { securityId: "id-NOTE1", side: "sell", quantity: "1,000,000" })).toEqual({
      ok: true,
      trade: { securityId: "id-NOTE1", side: "SELL", quantity: 1_000_000 },
    });
  });

  test.each([
    [{ securityId: "nope", side: "BUY", quantity: "1" }, /Pick a security/],
    [{ securityId: "id-TIPS1", side: "BUY", quantity: "1" }, /no valuation/],
    [{ securityId: "id-NOTE1", side: "HOLD", quantity: "1" }, /BUY or SELL/],
    [{ securityId: "id-NOTE1", side: "BUY", quantity: "" }, /positive/],
    [{ securityId: "id-NOTE1", side: "BUY", quantity: "-5" }, /positive/],
    [{ securityId: "id-NOTE1", side: "BUY", quantity: "abc" }, /positive/],
  ])("rejects bad input (%#)", (input, error) => {
    const r = parseTrade(rows, input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(error);
  });
});
