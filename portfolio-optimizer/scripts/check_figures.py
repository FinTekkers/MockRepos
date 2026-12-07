# Independent check of the optimiser's figures (README, Verification). Plain
# Python 3.10+, no packages: reads the data/ lines' readable "price" fields (a
# test checks they match the protos), estimates annualised means and the
# covariance with the statistics module, and finds each portfolio by a
# different method from the TypeScript solver: it enumerates every face of
# the capped simplex (each asset at 0, at its cap, or free), solves the
# stationary point on each face in closed form, keeps the feasible ones and
# takes the best. web/src/tests/page-load.test.ts expects these numbers.
# Usage: python3 scripts/check_figures.py data
import itertools, json, sys
from statistics import covariance, fmean

D = sys.argv[1]
SOFR = float(json.loads(open(f'{D}/prices/SOFR.jsonl').read().strip().split('\n')[-1])['price'])
RF = SOFR / 100 * 365 / 360

def closes(t):
    rows = [json.loads(l) for l in open(f'{D}/prices/{t}.jsonl')]
    return {r['asOf'][:10]: float(r['price']) for r in rows}

S = {t: closes(t) for t in ['SPY', 'XLK', 'TQQQ', 'BTCUSD', 'AAPL', 'NVDA']}

def estimate(tickers, window):
    dates = sorted(set.intersection(*[set(S[t]) for t in tickers]))
    r = {t: [S[t][dates[i]] / S[t][dates[i - 1]] - 1 for i in range(1, len(dates))] for t in tickers}
    n = len(dates) - 1 if window == 0 else min(window, len(dates) - 1)
    r = {t: v[-n:] for t, v in r.items()}
    mu = [fmean(r[t]) * 252 for t in tickers]
    cov = [[covariance(r[a], r[b]) * 252 for b in tickers] for a in tickers]
    return n, dates[-n], mu, cov

def lin(A, b):
    n = len(b); m = [row[:] + [b[i]] for i, row in enumerate(A)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(m[r][c]))
        if abs(m[p][c]) < 1e-14: return None
        m[c], m[p] = m[p], m[c]
        for r in range(c + 1, n):
            f = m[r][c] / m[c][c]
            for k in range(c, n + 1): m[r][k] -= f * m[c][k]
    x = [0.0] * n
    for r in range(n - 1, -1, -1):
        x[r] = (m[r][n] - sum(m[r][k] * x[k] for k in range(r + 1, n))) / m[r][r]
    return x

def stats(w, mu, cov):
    ret = sum(a * b for a, b in zip(w, mu))
    var = sum(w[i] * cov[i][j] * w[j] for i in range(len(w)) for j in range(len(w)))
    return ret, var ** 0.5

def faces(n, cap):
    for state in itertools.product('0cf', repeat=n):
        F = [i for i in range(n) if state[i] == 'f']
        base = [cap if s == 'c' else 0.0 for s in state]
        if sum(base) > 1 + 1e-12: continue
        yield F, base

def feasible(w, cap):
    return abs(sum(w) - 1) < 1e-9 and all(-1e-12 <= x <= cap + 1e-12 for x in w)

def on_face(F, base, cov, rhs_cols):
    """w_F = Σ_FF⁻¹ (Σ_k s_k v_k − Σ_FU w_U) for the columns v_k in rhs_cols:
    returns the particular part and one part per column."""
    A = [[cov[i][j] for j in F] for i in F]
    fixed = [sum(cov[i][j] * base[j] for j in range(len(base))) for i in F]
    p = lin(A, [-x for x in fixed])
    parts = [lin(A, [v[i] for i in F]) for v in rhs_cols]
    return (None, None) if p is None or any(q is None for q in parts) else (p, parts)

def min_variance(mu, cov, cap, target=None):
    n = len(mu); best = None
    for F, base in faces(n, cap):
        if not F:
            w = base
        else:
            cols = [[1.0] * n] + ([mu] if target is not None else [])
            p, parts = on_face(F, base, cov, cols)
            if p is None: continue
            # Unknown multipliers: Σw_F = 1 − Σbase (and μᵀw = target).
            need = [1 - sum(base)] + ([target - sum(mu[j] * base[j] for j in range(n))] if target is not None else [])
            rows = [[1.0] * n] + ([mu] if target is not None else [])
            M = [[sum(rows[r][F[k]] * parts[c][k] for k in range(len(F))) for c in range(len(cols))] for r in range(len(rows))]
            rhs = [need[r] - sum(rows[r][F[k]] * p[k] for k in range(len(F))) for r in range(len(rows))]
            s = lin(M, rhs)
            if s is None: continue
            w = base[:]
            for k, i in enumerate(F): w[i] = p[k] + sum(s[c] * parts[c][k] for c in range(len(cols)))
        if not feasible(w, cap): continue
        if target is not None and abs(stats(w, mu, cov)[0] - target) > 1e-9: continue
        v = stats(w, mu, cov)[1]
        if best is None or v < best[0] - 1e-15: best = (v, w)
    return best[1]

def max_sharpe(mu, cov, cap, rf):
    n = len(mu); best = None
    for F, base in faces(n, cap):
        cands = []
        if len(F) <= 1:
            w = base[:]
            if F: w[F[0]] = 1 - sum(base)
            cands.append(w)
        else:
            # Stationary on the face: Σ_F·w = a μ_F + c 1, Σw = 1: a line
            # w0 + a d; then the Sharpe ratio's peak along it in closed form.
            p, (one, m) = on_face(F, base, cov, [[1.0] * n, mu])
            if p is None: continue
            s1 = sum(one)
            if abs(s1) < 1e-14: continue
            c0 = (1 - sum(base) - sum(p)) / s1   # with a = 0
            ca = -sum(m) / s1                    # dc/da
            w0 = base[:]; d = [0.0] * n
            for k, i in enumerate(F):
                w0[i] = p[k] + c0 * one[k]
                d[i] = m[k] + ca * one[k]
            P = sum(x * y for x, y in zip(w0, mu)) - rf; Q = sum(x * y for x, y in zip(d, mu))
            R = sum(w0[i] * cov[i][j] * w0[j] for i in range(n) for j in range(n))
            Sx = sum(w0[i] * cov[i][j] * d[j] for i in range(n) for j in range(n))
            U = sum(d[i] * cov[i][j] * d[j] for i in range(n) for j in range(n))
            if abs(P * U - Q * Sx) < 1e-18: continue
            a = (Q * R - P * Sx) / (P * U - Q * Sx)
            cands.append([w0[i] + a * d[i] for i in range(n)])
        for w in cands:
            if not feasible(w, cap): continue
            ret, vol = stats(w, mu, cov)
            if vol <= 0: continue
            sh = (ret - rf) / vol
            if best is None or sh > best[0]: best = (sh, w)
    return best[1]

def show(label, w, mu, cov):
    ret, vol = stats(w, mu, cov)
    print(f'  {label}: w=[{", ".join(f"{x:.10f}" for x in w)}] ret={ret:.10f} vol={vol:.10f} sharpe={(ret - RF) / vol:.10f}')

print(f'SOFR {SOFR}% -> rf {RF:.10f}')
for tickers, window, cap in [
    (['SPY', 'XLK', 'TQQQ', 'BTCUSD', 'AAPL', 'NVDA'], 252, 1.0),
    (['SPY', 'XLK', 'TQQQ', 'BTCUSD', 'AAPL', 'NVDA'], 252, 0.4),
    (['SPY', 'XLK', 'TQQQ', 'BTCUSD'], 0, 1.0),
    (['SPY', 'XLK', 'TQQQ', 'BTCUSD'], 0, 0.4),
    (['AAPL', 'NVDA'], 0, 1.0),
    (['XLK', 'BTCUSD'], 0, 1.0),
]:
    n, start, mu, cov = estimate(tickers, window)
    print(f'{tickers} window={window} cap={cap} n={n} from {start}')
    print(f'  mu=[{", ".join(f"{x:.10f}" for x in mu)}]')
    print(f'  vol=[{", ".join(f"{cov[i][i] ** 0.5:.10f}" for i in range(len(mu)))}]')
    mv = min_variance(mu, cov, cap)
    show('minvar', mv, mu, cov)
    show('maxsharpe', max_sharpe(mu, cov, cap, RF), mu, cov)
    mid = (stats(mv, mu, cov)[0] + max(mu if cap >= 1 else [0])) / 2 if cap >= 1 else None
    if mid is not None:
        show(f'target {mid:.10f}', min_variance(mu, cov, cap, mid), mu, cov)
    if len(mu) == 2:
        s11, s12, s22 = cov[0][0], cov[0][1], cov[1][1]
        print(f'  closed-form 2-asset minvar w1={min(max((s22 - s12) / (s11 + s22 - 2 * s12), 0), 1):.10f} (unclipped {(s22 - s12) / (s11 + s22 - 2 * s12):.10f})')
        # Tangency without bounds: w ∝ Σ⁻¹(μ − rf).
        e1, e2 = mu[0] - RF, mu[1] - RF; det = s11 * s22 - s12 * s12
        z1, z2 = (s22 * e1 - s12 * e2) / det, (s11 * e2 - s12 * e1) / det
        print(f'  closed-form 2-asset tangency w1={z1 / (z1 + z2):.10f}')
