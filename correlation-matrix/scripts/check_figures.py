# Independent check of the page's figures (README, Verification). Plain
# Python 3: reads the data/ lines' readable "price" fields (a test checks
# they match the protos) and prints the correlations that
# web/src/tests/page-load.test.ts expects, using statistics.correlation.
# Usage: python3 scripts/check_figures.py data
import json, math, sys
from statistics import correlation
D = sys.argv[1]
def closes(t):
    return {json.loads(l)['asOf'][:10]: float(json.loads(l)['price']) for l in open(f'{D}/prices/{t}.jsonl')}
S = {t: closes(t) for t in ['SPY', 'XLK', 'TQQQ', 'BTCUSD', 'AAPL', 'NVDA']}
def rets(tickers):
    dates = sorted(set.intersection(*[set(S[t]) for t in tickers]))
    return dates[1:], {t: [math.log(S[t][dates[i]] / S[t][dates[i-1]]) for i in range(1, len(dates))] for t in tickers}
def matrix(tickers, window):
    d, r = rets(tickers)
    n = len(d) if window == 0 else min(window, len(d))
    print(f'matrix {tickers} window={window} n={n} {d[-n]}..{d[-1]}')
    for i, a in enumerate(tickers):
        for b in tickers[i+1:]:
            print(f'  {a}-{b} {correlation(r[a][-n:], r[b][-n:]):.12f}')
matrix(['SPY', 'XLK', 'TQQQ', 'BTCUSD'], 0)
matrix(['SPY', 'XLK', 'TQQQ', 'BTCUSD'], 252)
matrix(['SPY', 'XLK', 'TQQQ', 'BTCUSD', 'AAPL', 'NVDA'], 0)
for a, b in [('SPY', 'BTCUSD'), ('SPY', 'XLK'), ('AAPL', 'NVDA')]:
    d, r = rets([a, b]); W = 60
    vals = [(d[t], correlation(r[a][t-W+1:t+1], r[b][t-W+1:t+1])) for t in range(W-1, len(d))]
    lo = min(vals, key=lambda v: v[1]); hi = max(vals, key=lambda v: v[1])
    print(f'rolling {a}-{b}: {len(vals)} points, first {vals[0][0]} {vals[0][1]:.12f}, last {vals[-1][0]} {vals[-1][1]:.12f}, min {lo[0]} {lo[1]:.6f}, max {hi[0]} {hi[1]:.6f}')
