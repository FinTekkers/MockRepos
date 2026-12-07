// The page's server side end to end over loopback gRPC: a mock server on an
// ephemeral 127.0.0.1 port, the route's load reading from it. The numbers
// are checked against scripts/verify.py, an independent Python rebuild of
// the path from data/'s readable summaries (README: Verification).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as grpc from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { loadStore } from "../../../mock-services/src/store";
import { loadRunoffPage, resetHoldings, type RunoffPageData } from "$lib/server/runoff-page";
import { capsFor, projectRunoff, summary } from "$lib/runoff/runoff";
import { load } from "../routes/+page.server";

// Printed by `python3 scripts/verify.py` for the recorded data.
const PY = {
  start: { bills: 589438926700.0, coupons: 3898393367500.0 },
  maturing24: 1521414695100.0,
  byCap: {
    0: { runoff: 0, end: 4487832294200.0, endBills: 380353673775.0, month12: 4487832294200.0, capBinding: 24 },
    5e9: { runoff: 120000000000.0, end: 4367832294200.0, endBills: 350353673775.0, month12: 4427832294200.0, capBinding: 24 },
    25e9: { runoff: 583602043500.0, end: 3904230250700.0, endBills: 234453162900.0, month12: 4191127327400.0, capBinding: 19 },
    60e9: { runoff: 1051451643400.0, end: 3436380650800.0, endBills: 117490762925.0, month12: 3896970298600.0, capBinding: 10 },
  } as Record<number, { runoff: number; end: number; endBills: number; month12: number; capBinding: number }>,
};

let server: grpc.Server;
let tmp: string;
beforeAll(async () => {
  const started = await startServer("127.0.0.1:0", loadStore());
  server = started.server;
  process.env.MOCK_GRPC_ADDR = `127.0.0.1:${started.port}`;
  tmp = mkdtempSync(join(tmpdir(), "qt-runoff-"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterAll(() => {
  server?.forceShutdown();
  rmSync(tmp, { recursive: true, force: true });
  delete process.env.MOCK_GRPC_ADDR;
  vi.restoreAllMocks();
});

async function page(): Promise<Extract<RunoffPageData, { ok: true }>> {
  const data = await loadRunoffPage();
  if (!data.ok) throw new Error(data.error);
  return data;
}

describe("load over the mock", () => {
  test("starting holdings and 24 months of maturities match the Python rebuild", async () => {
    const d = await page();
    expect(d.asOf).toBe("2026-12-02");
    expect(d.positions).toBe(436);
    expect(d.start.bills).toBeCloseTo(PY.start.bills, 0);
    expect(d.start.coupons).toBeCloseTo(PY.start.coupons, 0);
    expect(d.maturities).toHaveLength(24);
    expect(d.maturities[0].month).toBe("2026-12");
    expect(d.maturities[23].month).toBe("2028-11");
    expect(d.maturities.reduce((s, m) => s + m.total, 0)).toBeCloseTo(PY.maturing24, 0);
  });

  test("the default (file) cap of $0: nothing runs off, the path matches Python", async () => {
    const d = await page();
    const s = summary(d.start, d.rows);
    expect(d.rows.every((r) => r.cap === 0 && r.runoff.total === 0)).toBe(true);
    expect(s.end).toBeCloseTo(PY.byCap[0].end, 0);
    expect(d.rows[23].holdings.bills).toBeCloseTo(PY.byCap[0].endBills, 0);
  });

  test("$5B, $25B and $60B caps: runoff, end holdings, end bills, month 12 and binding months match Python", async () => {
    const d = await page();
    const months = d.maturities.map((m) => m.month);
    for (const cap of [5e9, 25e9, 60e9]) {
      const rows = projectRunoff(d.start, d.maturities, capsFor(months, cap), d.assumptions.reinvestment.billsShare);
      const s = summary(d.start, rows);
      const py = PY.byCap[cap];
      expect(s.runoff, `cap ${cap}`).toBeCloseTo(py.runoff, 0);
      expect(s.end, `cap ${cap}`).toBeCloseTo(py.end, 0);
      expect(rows[23].holdings.bills, `cap ${cap}`).toBeCloseTo(py.endBills, 0);
      expect(rows[11].holdings.total, `cap ${cap}`).toBeCloseTo(py.month12, 0);
      expect(s.capBinding, `cap ${cap}`).toBe(py.capBinding);
    }
  });

  test("each month's securities: coupon rates from Security.Search, summing to the month", async () => {
    const d = await page();
    for (const m of d.maturities) {
      expect(m.securities.reduce((s, x) => s + x.face, 0)).toBeCloseTo(m.total, 0);
      expect(m.securities.every((x) => x.couponRate !== null)).toBe(true);
    }
    const bills = d.maturities.flatMap((m) => m.securities).filter((x) => x.productType === "TBILL");
    expect(bills.length).toBe(50);
    expect(bills.every((b) => b.couponRate === 0)).toBe(true);
  });

  test("the route's load is the page load", async () => {
    const d = (await load()) as Extract<RunoffPageData, { ok: true }>;
    expect(d.ok).toBe(true);
    expect(d.rows).toHaveLength(24);
  });

  test("an edited assumptions file applies on the next load; a bad one is an error the page shows", async () => {
    const file = join(tmp, "a.json");
    writeFileSync(file, JSON.stringify({ treasuryCap: { perMonth: 25e9, overrides: { "2026-12": 0 } }, reinvestment: { billsShare: 0.25 } }));
    process.env.RUNOFF_ASSUMPTIONS = file;
    const d = await page();
    expect(d.rows[0].cap).toBe(0);
    expect(d.rows[1].cap).toBe(25e9);
    writeFileSync(file, JSON.stringify({ treasuryCap: { perMonth: -5 }, reinvestment: { billsShare: 0.25 } }));
    const bad = await loadRunoffPage();
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toMatch(/assumptions\.json: treasuryCap\.perMonth/);
    delete process.env.RUNOFF_ASSUMPTIONS;
  });

  test("a date not in the recording: an error the page shows, not a throw", async () => {
    process.env.RUNOFF_AS_OF = "2026-11-25";
    resetHoldings();
    const d = await loadRunoffPage();
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.error).toMatch(/2026-11-25.*Not recorded/);
    delete process.env.RUNOFF_AS_OF;
  });
});
