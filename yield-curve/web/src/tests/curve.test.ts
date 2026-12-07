/**
 * The curve maths. A synthetic flat curve checks the identities (bootstrap
 * recovers it; par = zero = forward = the flat rate); the recorded
 * 25 Nov 2026 benchmarks check the bootstrap against an independent Python
 * bootstrap (closed-form bill zeros, then bisection for the 2Y note):
 *   bill zeros 4.165935 % (24 Dec 2026) … 4.510572 % (28 Oct 2027),
 *   2Y node (31 Oct 2028) 4.601466 %.
 */
import { describe, expect, test } from "vitest";
import { accruedInterest } from "$lib/curve/bond";
import {
  bootstrap,
  discount,
  discountFactor,
  forwardRate,
  interpolate,
  parYield,
  presentValue,
  sample,
  zeroFromDiscount,
} from "$lib/curve/curve";
import { pricedOn, selectBenchmarks } from "$lib/curve/select";
import type { Treasury } from "$lib/curve/types";
import { curveDate, securities } from "./fixtures";

const SETTLE = "2026-11-25";

describe("interpolate", () => {
  const nodes = [
    { t: 1, rate: 0.04 },
    { t: 3, rate: 0.05 },
  ];
  test("linear between nodes, flat outside", () => {
    expect(interpolate(nodes, 2)).toBeCloseTo(0.045, 12);
    expect(interpolate(nodes, 0.1)).toBe(0.04);
    expect(interpolate(nodes, 30)).toBe(0.05);
    expect(() => interpolate([], 1)).toThrow();
  });
});

describe("discount factors", () => {
  test("semiannual compounding and its inverse", () => {
    expect(discountFactor(0.05, 1)).toBeCloseTo(1 / 1.025 ** 2, 14);
    expect(zeroFromDiscount(discountFactor(0.0437, 7.3), 7.3)).toBeCloseTo(0.0437, 12);
    expect(discount([{ t: 1, rate: 0.05 }], 0)).toBe(1);
  });
});

describe("a flat 5 % curve", () => {
  const flat = [{ t: 0.1, rate: 0.05 }];
  const mk = (kind: Treasury["kind"], coupon: number, maturityDate: string): Treasury => ({
    uuid: maturityDate,
    cusip: maturityDate,
    kind,
    coupon,
    issueDate: "2026-11-15",
    datedDate: "2026-11-15",
    maturityDate,
  });
  const universe = [
    mk("bill", 0, "2027-02-25"),
    mk("bill", 0, "2027-11-25"),
    mk("note", 4, "2029-11-15"),
    mk("note", 6, "2036-11-15"),
    mk("bond", 5, "2056-11-15"),
  ];
  const nodes = bootstrap(
    universe.map((security) => ({ security, dirty: presentValue(flat, security, SETTLE) })),
    SETTLE
  );

  test("bootstrapping prices made on it gives it back", () => {
    expect(nodes).toHaveLength(5);
    for (const n of nodes) expect(n.rate).toBeCloseTo(0.05, 10);
  });

  test("par, zero and forward rates all equal the flat rate", () => {
    for (const t of [0.25, 1, 2, 10, 29]) {
      expect(parYield(nodes, t)).toBeCloseTo(0.05, 10);
      expect(forwardRate(nodes, t)).toBeCloseTo(0.05, 10);
    }
  });
});

describe("the 25 Nov 2026 curve", () => {
  const priced = pricedOn(securities, curveDate(SETTLE).quotes, SETTLE);
  const selected = selectBenchmarks(priced, SETTLE);
  const benchmarks = selected.map((s) => ({
    security: s.security,
    dirty: s.price + accruedInterest(s.security, SETTLE),
  }));
  const nodes = bootstrap(benchmarks, SETTLE);

  test("one node per benchmark, increasing in t", () => {
    expect(nodes).toHaveLength(13);
    for (let i = 1; i < nodes.length; i++) expect(nodes[i].t).toBeGreaterThan(nodes[i - 1].t);
  });

  test("bill and 2Y nodes match the independent Python bootstrap", () => {
    expect(nodes.slice(0, 7).map((n) => +(n.rate * 100).toFixed(6))).toEqual([
      4.165935, 4.215501, 4.253733, 4.324225, 4.432025, 4.510572, 4.601466,
    ]);
  });

  test("every benchmark reprices to its dirty price", () => {
    for (const b of benchmarks) {
      expect(presentValue(nodes, b.security, SETTLE)).toBeCloseTo(b.dirty, 8);
    }
  });

  test("near-par on-the-runs: par yields within 1.5 bp of their own yields", () => {
    for (const [label, cusip, ytm] of [
      ["2Y", "91282CRU7", 0.0460619],
      ["10Y", "91282CRX1", 0.04816578],
    ] as const) {
      const s = selected.find((x) => x.label === label)!;
      expect(s.security.cusip).toBe(cusip);
      const t = nodes[selected.indexOf(s)].t;
      expect(Math.abs(parYield(nodes, t) - ytm)).toBeLessThan(1.5e-4);
    }
  });

  test("a 1y forward chains two zero rates", () => {
    const f = forwardRate(nodes, 1);
    const growth = (1 + interpolate(nodes, 2) / 2) ** 4 / (1 + interpolate(nodes, 1) / 2) ** 2;
    expect((1 + f / 2) ** 2).toBeCloseTo(growth, 12);
  });
});

test("sample walks a grid inclusive of both ends", () => {
  const pts = sample((t) => t, 0, 1, 0.25);
  expect(pts.map((p) => p.t)).toEqual([0, 0.25, 0.5, 0.75, 1]);
});
