# Independent check of the page's figures (README, Verification). Plain
# Python 3, no packages: reads data/account.json, data/targets.json and the
# data/ price lines' readable "price" fields (a test checks they match the
# protos), and recomputes the drift and both trade lists from the rules in
# the README, written separately from web/src/lib/rebal/rebalance.ts.
# web/src/tests/page-load.test.ts expects these numbers.
# Usage: python3 scripts/check_figures.py data
import json, math, sys

D = sys.argv[1]
acct = json.load(open(f'{D}/account.json'))
cfg = json.load(open(f'{D}/targets.json'))

def close_on(t, date):
    rows = [json.loads(l) for l in open(f'{D}/prices/{t}.jsonl')]
    return [float(r['price']) for r in rows if r['asOf'][:10] <= date][-1]

def run(date, band_kind, band, buffer, min_trade, mode):
    tick = list(cfg['targets'])
    q = {h['ticker']: h['quantity'] for h in acct['holdings']}
    p = {t: close_on(t, date) for t in tick}
    cash = acct['cash']
    V = cash + sum(q[t] * p[t] for t in tick)
    tgt = {t: cfg['targets'][t] * (1 - buffer) for t in tick}
    w = {t: q[t] * p[t] / V for t in tick}
    drift = {t: w[t] - tgt[t] for t in tick}
    if band_kind == 'absolute':
        breach = [t for t in tick if abs(drift[t]) > band]
    else:
        breach = [t for t in tick if abs(drift[t]) / tgt[t] > band]
    want = {t: tgt[t] * V for t in tick}
    n = {t: 0 for t in tick}
    if mode == 'full':
        for t in tick:
            x = (want[t] - q[t] * p[t]) / p[t]
            n[t] = -min(round(-x), q[t]) if x < 0 else math.floor(x)
        for t in tick:
            if n[t] and abs(n[t]) * p[t] < min_trade: n[t] = 0
        def cash_after(): return cash - sum(n[t] * p[t] for t in tick)
        while cash_after() < buffer * V - 1e-9:
            buys = [t for t in tick if n[t] > 0]
            if not buys: break
            t = max(buys, key=lambda t: (q[t] + n[t]) * p[t] - want[t])
            n[t] -= 1
            if 0 < n[t] and n[t] * p[t] < min_trade: n[t] = 0
    else:
        spare = cash - buffer * V
        short = {t: max(0.0, want[t] - q[t] * p[t]) for t in tick}
        tot = sum(short.values())
        k = min(1.0, spare / tot) if tot > 0 else 0
        for t in tick: n[t] = math.floor(short[t] * k / p[t])
        while True:
            left = spare - sum(n[t] * p[t] for t in tick)
            ok = [t for t in tick if want[t] - (q[t] + n[t]) * p[t] > 0 and p[t] <= left]
            if not ok: break
            n[max(ok, key=lambda t: want[t] - (q[t] + n[t]) * p[t])] += 1
        for t in tick:
            if n[t] and n[t] * p[t] < min_trade: n[t] = 0
    cash2 = cash - sum(n[t] * p[t] for t in tick)
    print(f'{date} {band_kind} {band} buffer={buffer} min={min_trade} {mode}: V={V:.6f} breach={breach}')
    print('  drift pts ' + ' '.join(f'{t}={drift[t] * 100:.6f}' for t in tick))
    print('  trades ' + ', '.join(f'{"BUY" if n[t] > 0 else "SELL"} {abs(n[t])} {t}' for t in tick if n[t]))
    print(f'  cash after {cash2:.6f}; weights after ' + ' '.join(f'{t}={(q[t] + n[t]) * p[t] / V * 100:.6f}' for t in tick))

run('2026-12-04', 'relative', 0.25, 0.01, 500, 'full')
run('2026-12-04', 'absolute', 0.05, 0.01, 500, 'full')
run('2026-12-04', 'relative', 0.25, 0.01, 500, 'cashflow')
run('2026-12-04', 'relative', 0.25, 0.0, 0, 'full')
run('2026-06-30', 'absolute', 0.03, 0.02, 1000, 'full')
