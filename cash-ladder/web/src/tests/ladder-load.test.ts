// The page's server side end to end over loopback gRPC: a mock server on an
// ephemeral 127.0.0.1 port, the route's load reading from it. The numbers
// are checked against scripts/verify.py, an independent Python rebuild of
// the ladder from data/'s readable summaries (README: Verification).
import type * as grpc from "@grpc/grpc-js";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { startServer } from "../../../mock-services/src/server";
import { loadStore } from "../../../mock-services/src/store";
import { loadLadderPage, resetProjections, type LadderPageData } from "$lib/server/ladder-page";
import { load } from "../routes/+page.server";

// Printed by `python3 scripts/verify.py` for the recorded data.
const PY = {
  coupon: 744342025869.28,
  principal: 2963176116012.1,
  months: {
    "2026-12": [1930927571.25, 227870789600.0],
    "2027-02": [23551737017.25, 160529363200.0],
    "2031-08": [16344759580.19, 40495897100.0],
    "2036-11": [12946673341.25, 8519558500.0],
  } as Record<string, [number, number]>,
  largest: ["2026-12", "2027-02", "2027-01", "2027-11", "2027-05"],
};

let server: grpc.Server;
beforeAll(async () => {
  const started = await startServer("127.0.0.1:0", loadStore());
  server = started.server;
  process.env.MOCK_GRPC_ADDR = `127.0.0.1:${started.port}`;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterAll(() => {
  server?.forceShutdown();
  delete process.env.MOCK_GRPC_ADDR;
  delete process.env.LADDER_AS_OF;
  vi.restoreAllMocks();
});

async function page(month?: string): Promise<Extract<LadderPageData, { ok: true }>> {
  const data = await loadLadderPage(month);
  if (!data.ok) throw new Error(data.error);
  return data;
}

describe("load over the mock", () => {
  test("120 months from the as-of month; totals match the independent Python rebuild", async () => {
    const d = await page();
    expect(d.asOf).toBe("2026-12-02");
    expect(d.rows).toHaveLength(120);
    expect(d.rows[0].month).toBe("2026-12");
    expect(d.until).toBe("2036-11-30");
    expect(d.totals.coupon).toBeCloseTo(PY.coupon, 0);
    expect(d.totals.principal).toBeCloseTo(PY.principal, 0);
    expect(d.rows[119].cumulative).toBeCloseTo(PY.coupon + PY.principal, 0);
  });

  test("sample months and the largest months match the Python rebuild", async () => {
    const d = await page();
    for (const [month, [coupon, principal]] of Object.entries(PY.months)) {
      const r = d.rows.find((x) => x.month === month)!;
      expect(r.coupon, month).toBeCloseTo(coupon, 1);
      expect(r.principal, month).toBeCloseTo(principal, 1);
    }
    expect(d.largest.map((r) => r.month)).toEqual(PY.largest);
  });

  test("hand check: 912828YS3 (1.75%, face 54,497,640,800) pays 476,854,357 on 15 May 2027", async () => {
    const d = await page("2027-05");
    const f = d.monthFlows.find((x) => x.cusip === "912828YS3" && x.kind === "COUPON")!;
    expect(f.date).toBe("2027-05-15");
    expect(f.amount).toBeCloseTo((54_497_640_800 * 0.0175) / 2, 2);
  });

  test("drill-down: the picked month's flows sum to its row; a bad month falls back to the first", async () => {
    const d = await page("2027-02");
    expect(d.month).toBe("2027-02");
    const row = d.rows.find((r) => r.month === "2027-02")!;
    expect(d.monthFlows).toHaveLength(row.flows);
    expect(d.monthFlows.reduce((s, f) => s + f.amount, 0)).toBeCloseTo(row.total, 2);
    expect((await page("1999-01")).month).toBe("2026-12");
  });

  test("exclusions: the cash row and the 8 FRNs (principal kept)", async () => {
    const d = await page();
    expect(d.excluded.filter((x) => x.productType === "TREASURY_FRN")).toHaveLength(8);
    expect(d.excluded.every((x) => x.productType === "TREASURY_FRN" ? x.principalIncluded : x.productType === "CURRENCY")).toBe(true);
  });

  test("the route's load passes ?month through", async () => {
    const d = (await load({ url: new URL("http://127.0.0.1/?month=2030-05") })) as Extract<LadderPageData, { ok: true }>;
    expect(d.month).toBe("2030-05");
  });

  test("a date not in the recording: an error the page shows, not a throw", async () => {
    process.env.LADDER_AS_OF = "2026-11-25";
    resetProjections();
    const d = await loadLadderPage();
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.error).toMatch(/2026-11-25.*Not recorded/);
    delete process.env.LADDER_AS_OF;
  });
});
