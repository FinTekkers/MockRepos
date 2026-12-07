# Independent check of the page's figures (README, Verification). Plain
# Python 3 (no numpy): reads the data/ lines' readable "price" fields (a
# test checks they match the protos) and prints, per ticker, the latest
# rolling 20/60/120-day vol, the latest EWMA (lambda 0.94, seeded with the
# mean r^2 of the first 20 returns), the full-sample vol and the vol cone
# (statistics.quantiles, method="inclusive" = type 7), which
# web/src/tests/page-load.test.ts expects.
# Usage: python3 scripts/check_figures.py data
import json, math, sys
import statistics as st
D = sys.argv[1] if len(sys.argv) > 1 else 'data'
for t in ['SPY', 'XLK', 'TQQQ', 'BTCUSD']:
    P = 365 if t == 'BTCUSD' else 252
    rows = [json.loads(l) for l in open(f'{D}/prices/{t}.jsonl')]
    c = [float(r['price']) for r in rows]
    r = [math.log(c[i] / c[i - 1]) for i in range(1, len(c))]
    roll = lambda w: [st.stdev(r[i - w:i]) * math.sqrt(P) for i in range(w, len(r) + 1)]
    v = sum(x * x for x in r[:20]) / 20
    for x in r[20:]: v = 0.94 * v + 0.06 * x * x
    print(t, 'P', P, 'returns', len(r), rows[0]['asOf'][:10], rows[-1]['asOf'][:10])
    print('  latest', {w: round(roll(w)[-1], 10) for w in (20, 60, 120)}, 'ewma', round(math.sqrt(v * P), 10),
          'full', round(st.stdev(r) * math.sqrt(P), 10), 'first20', round(roll(20)[0], 10))
    for w in (10, 20, 60, 120, 250):
        x = roll(w); q = st.quantiles(x, n=4, method='inclusive')
        print(f'  cone {w}: n={len(x)} min={min(x):.10f} q25={q[0]:.10f} med={q[1]:.10f} q75={q[2]:.10f} max={max(x):.10f} latest={x[-1]:.10f}')
