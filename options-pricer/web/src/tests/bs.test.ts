/**
 * Black-Scholes-Merton maths. Textbook figures are from Hull, "Options,
 * Futures, and Other Derivatives" (the worked examples quoted per test, to
 * the printed precision); tighter figures come from the independent plain
 * Python check (scripts/check_figures.py: math.erfc, closed forms written
 * out separately, bisection for implied vol).
 */
import { describe, expect, test } from "vitest";
import {
  d1d2,
  greeks,
  impliedVol,
  normCdf,
  normPdf,
  parity,
  perUnit,
  price,
  priceBounds,
  sofrToContinuous,
  type Inputs,
} from "$lib/options/bs";

const hull156: Inputs = { spot: 42, strike: 40, T: 0.5, r: 0.1, q: 0, sigma: 0.2 };
const hull191: Inputs = { spot: 49, strike: 50, T: 20 / 52, r: 0.05, q: 0, sigma: 0.2 };
const hull171: Inputs = { spot: 930, strike: 900, T: 2 / 12, r: 0.08, q: 0.03, sigma: 0.2 };

describe("normal distribution", () => {
  test("known values of N(x)", () => {
    expect(normCdf(0)).toBe(0.5);
    expect(normCdf(1.959963984540054)).toBeCloseTo(0.975, 14);
    expect(normCdf(-1)).toBeCloseTo(0.15865525393145707, 14);
    expect(normCdf(2.326347874040841)).toBeCloseTo(0.99, 14);
  });

  test("symmetry, tails and NaN", () => {
    for (const x of [0.1, 0.77, 1.5, 3, 6, 9]) expect(normCdf(x) + normCdf(-x)).toBeCloseTo(1, 14);
    expect(normCdf(-40)).toBe(0);
    expect(normCdf(40)).toBe(1);
    // Absolute accuracy ~1e-16 (Marsaglia's series), not relative, in the far tail.
    expect(normCdf(-8)).toBeCloseTo(6.22096057427e-16, 15);
    expect(normCdf(-5)).toBeCloseTo(2.866515718791939e-7, 15);
    expect(Number.isNaN(normCdf(NaN))).toBe(true);
  });

  test("density", () => {
    expect(normPdf(0)).toBeCloseTo(0.3989422804014327, 15);
    expect(normPdf(1)).toBeCloseTo(0.24197072451914337, 15);
  });
});

describe("prices against Hull's worked examples", () => {
  test("Hull Example 15.6: S 42, K 40, r 10%, σ 20%, T 0.5 → d1 0.7693, d2 0.6278, call 4.76, put 0.81", () => {
    const { d1, d2 } = d1d2(hull156);
    expect(d1).toBeCloseTo(0.7693, 4);
    expect(d2).toBeCloseTo(0.6278, 4);
    expect(price("call", hull156)).toBeCloseTo(4.76, 2);
    expect(price("put", hull156)).toBeCloseTo(0.81, 2);
    // Independent check (Python, math.erfc) to 1e-10.
    expect(price("call", hull156)).toBeCloseTo(4.759422392871535, 10);
    expect(price("put", hull156)).toBeCloseTo(0.8085993729000958, 10);
  });

  test("Hull Example 17.1 (dividend yield): index 930, K 900, r 8%, q 3%, σ 20%, 2 months → call 51.83", () => {
    expect(d1d2(hull171).d1).toBeCloseTo(0.5444, 3);
    expect(d1d2(hull171).d2).toBeCloseTo(0.4628, 3);
    expect(price("call", hull171)).toBeCloseTo(51.83, 2);
    expect(price("put", hull171)).toBeCloseTo(14.550996773772397, 10);
  });

  test("put-call parity holds for model prices, with and without dividends", () => {
    for (const m of [hull156, hull191, hull171]) {
      expect(parity(price("call", m), price("put", m), m).gap).toBeCloseTo(0, 11);
    }
    const p = parity(4.76, 0.81, hull156);
    expect(p.rhs).toBeCloseTo(42 - 40 * Math.exp(-0.05), 12);
    expect(p.gap).toBeCloseTo(4.76 - 0.81 - p.rhs, 12);
  });

  test("prices stay within the no-arbitrage bounds and rise with σ", () => {
    for (const type of ["call", "put"] as const) {
      const b = priceBounds(type, hull171);
      let prev = -Infinity;
      for (const sigma of [0.01, 0.1, 0.3, 0.8, 2]) {
        const v = price(type, { ...hull171, sigma });
        expect(v).toBeGreaterThanOrEqual(b.lower - 1e-12);
        expect(v).toBeLessThan(b.upper);
        expect(v).toBeGreaterThan(prev);
        prev = v;
      }
    }
  });

  test("invalid inputs throw", () => {
    expect(() => price("call", { ...hull156, spot: 0 })).toThrow(/spot/);
    expect(() => price("call", { ...hull156, T: 0 })).toThrow(/expiry/);
    expect(() => greeks("put", { ...hull156, sigma: -0.1 })).toThrow(/volatility/);
    expect(() => price("call", { ...hull156, r: NaN })).toThrow(/rate/);
  });
});

describe("greeks", () => {
  test("Hull Example 19.1 (S 49, K 50, r 5%, σ 20%, 20 weeks): call delta 0.522, gamma 0.066, vega 12.1, theta −4.31/yr, rho 8.91", () => {
    const g = greeks("call", hull191);
    expect(g.price).toBeCloseTo(2.4, 2);
    expect(g.delta).toBeCloseTo(0.522, 3);
    expect(g.gamma).toBeCloseTo(0.0655, 3);
    expect(g.vega).toBeCloseTo(12.1, 1);
    expect(g.theta).toBeCloseTo(-4.31, 2);
    expect(g.rho).toBeCloseTo(8.91, 2);
  });

  test("put greeks with a dividend yield match the independent check", () => {
    const g = greeks("put", hull171);
    expect(g.delta).toBeCloseTo(-0.2915944705914902, 12);
    expect(g.gamma).toBeCloseTo(0.004507403861694335, 14);
    expect(g.vega).toBeCloseTo(129.94845333264766, 9);
    expect(g.theta).toBeCloseTo(-63.24584937518252, 9);
    expect(g.rho).toBeCloseTo(-47.62230907064304, 9);
  });

  test("call − put relations: Δc − Δp = e^(−qT), same gamma and vega", () => {
    const c = greeks("call", hull171);
    const p = greeks("put", hull171);
    expect(c.delta - p.delta).toBeCloseTo(Math.exp(-0.03 * (2 / 12)), 14);
    expect(c.gamma).toBe(p.gamma);
    expect(c.vega).toBe(p.vega);
    expect(c.rho - p.rho).toBeCloseTo(900 * (2 / 12) * Math.exp(-0.08 * (2 / 12)), 10);
  });

  test("greeks agree with finite differences of the price", () => {
    const h = 1e-4;
    for (const type of ["call", "put"] as const) {
      const g = greeks(type, hull171);
      const at = (d: Partial<Inputs>) => price(type, { ...hull171, ...d });
      expect(g.delta).toBeCloseTo((at({ spot: 930 + h }) - at({ spot: 930 - h })) / (2 * h), 6);
      expect(g.gamma).toBeCloseTo((at({ spot: 930 + 0.01 }) - 2 * at({}) + at({ spot: 930 - 0.01 })) / 1e-4, 5);
      expect(g.vega).toBeCloseTo((at({ sigma: 0.2 + h }) - at({ sigma: 0.2 - h })) / (2 * h), 4);
      expect(g.rho).toBeCloseTo((at({ r: 0.08 + h }) - at({ r: 0.08 - h })) / (2 * h), 4);
      // Theta is −∂V/∂T (time passing shortens T).
      expect(g.theta).toBeCloseTo(-(at({ T: 2 / 12 + h }) - at({ T: 2 / 12 - h })) / (2 * h), 3);
    }
  });

  test("perUnit: vega per vol point, rho per 1%, theta per calendar day", () => {
    const g = perUnit(greeks("call", hull191));
    expect(g.vega).toBeCloseTo(0.121, 3);
    expect(g.rho).toBeCloseTo(0.0891, 4);
    expect(g.theta).toBeCloseTo(-4.305329822932573 / 365, 12);
    expect(g.delta).toBe(greeks("call", hull191).delta);
  });
});

describe("implied volatility", () => {
  test("recovers σ from model prices, calls and puts, across moneyness", () => {
    for (const type of ["call", "put"] as const) {
      for (const strike of [800, 930, 1050]) {
        for (const sigma of [0.1, 0.2, 0.9]) {
          const m = { ...hull171, strike, sigma };
          const iv = impliedVol(type, price(type, m), m);
          expect(iv.ok, `${type} ${strike} ${sigma}`).toBe(true);
          if (iv.ok) expect(iv.sigma).toBeCloseTo(sigma, 6);
        }
      }
    }
  });

  test("Hull 15.6's printed call price 4.76 → σ ≈ 20%; Newton converges in a few steps", () => {
    const iv = impliedVol("call", 4.76, hull156);
    expect(iv).toMatchObject({ ok: true, method: "newton" });
    if (iv.ok) {
      expect(iv.sigma).toBeCloseTo(0.2, 3);
      expect(iv.iterations).toBeLessThan(8);
    }
  });

  test("falls back to bisection when vega is ~0 at the current guess (out of the money, tiny σ start)", () => {
    const m = { ...hull156, strike: 50, sigma: 0.25 };
    const iv = impliedVol("call", price("call", m), m, { start: 0.001 });
    expect(iv).toMatchObject({ ok: true, method: "bisection" });
    if (iv.ok) expect(iv.sigma).toBeCloseTo(0.25, 8);
  });

  test("falls back to bisection when a Newton step leaves the bracket (start far above the root)", () => {
    const m = { ...hull156, strike: 30, sigma: 0.15 };
    const iv = impliedVol("put", price("put", m), m, { start: 4.5 });
    expect(iv.ok && iv.sigma).toBeCloseTo(0.15, 8);
    expect(iv.ok && iv.method).toBe("bisection");
  });

  test("a price indistinguishable from intrinsic is rejected (σ is not identified)", () => {
    const m = { ...hull156, strike: 20, sigma: 0.05 };
    expect(impliedVol("call", price("call", m), m).ok).toBe(false);
  });

  test("matches the independent bisection on the page defaults (call 15.00 → 17.7462%)", () => {
    const m = { spot: 728.080017, strike: 730, T: 30 / 365, r: sofrToContinuous(3.91), q: 0 };
    const iv = impliedVol("call", 15, m);
    expect(iv.ok && iv.sigma).toBeCloseTo(0.17746234695968616, 8);
  });

  test("prices outside the no-arbitrage bounds are rejected, not solved", () => {
    expect(impliedVol("call", 1.5, hull156)).toMatchObject({ ok: false, error: expect.stringMatching(/no-arbitrage/) });
    expect(impliedVol("call", 42, hull156)).toMatchObject({ ok: false });
    expect(impliedVol("put", 0, hull156)).toMatchObject({ ok: false });
    expect(impliedVol("put", NaN, hull156)).toMatchObject({ ok: false });
  });
});

describe("SOFR as a continuous rate", () => {
  test("365·ln(1 + s/360): 3.91% → 3.96409%", () => {
    expect(sofrToContinuous(3.91)).toBeCloseTo(0.039640902873244475, 14);
    expect(sofrToContinuous(0)).toBe(0);
  });
});
