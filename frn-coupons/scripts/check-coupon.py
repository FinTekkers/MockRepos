#!/usr/bin/env python3
# Run from the project folder: python3 scripts/check-coupon.py
# Not part of npm test: an independent second implementation (Python decimal,
# no shared code) used to verify one past coupon. No network.
# Independent check: 91282CNQ0 coupon for 31 Jul 2026 -> 31 Oct 2026, decimal arithmetic.
import json, datetime as dt
from decimal import Decimal as D, ROUND_HALF_UP, getcontext
getcontext().prec = 50
q9 = lambda x: x.quantize(D('1e-9'), rounding=ROUND_HALF_UP)
rows = [json.loads(l) for l in open('data/prices/UST_13W_HIGH_DISCOUNT_RATE.jsonl')]
fix = [(dt.date.fromisoformat(r['asOf'][:10]), D(r['price'])/100) for r in rows]
spread = D('0.159')/100
start, end = dt.date(2026,7,31), dt.date(2026,10,31)
# lockout: Oct 31 2026 is a Saturday; the two business days before are Thu 29, Fri 30 Oct (no holidays).
lock = dt.date(2026,10,29); lockref = lock - dt.timedelta(days=1)
def index(day):
    a = [f for f in fix if f[0] < day][-1]
    d = a[1]
    return a, q9(360*d/(360 - d*91))
total = D(0); seen = {}
d = start
while d < end:
    ref = lockref if d >= lock else d
    a, i = index(ref)
    seen.setdefault(a[0], (a[1], i))
    total += q9(max(D(0), i + spread)/360)
    d += dt.timedelta(days=1)
for k,(r,i) in seen.items(): print(k, r*100, 'index', i)
print('days', (end-start).days, 'sum', total, 'per100', total*100, 'per 1,000,000', total*1000000)
