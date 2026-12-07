# Independent check of the pricer's figures (README, Verification). Plain
# Python 3 (no numpy/scipy): N(x) from math.erfc, implied vol by plain
# bisection, and the same closed forms written out separately. Prints the
# numbers web/src/tests/bs.test.ts expects.
# Usage: python3 scripts/check_figures.py
import math, json, sys

N = lambda x: 0.5 * math.erfc(-x / math.sqrt(2))
n = lambda x: math.exp(-x * x / 2) / math.sqrt(2 * math.pi)

def bsm(S, K, T, r, q, v):
    d1 = (math.log(S / K) + (r - q + v * v / 2) * T) / (v * math.sqrt(T)); d2 = d1 - v * math.sqrt(T)
    c = S * math.exp(-q * T) * N(d1) - K * math.exp(-r * T) * N(d2)
    p = K * math.exp(-r * T) * N(-d2) - S * math.exp(-q * T) * N(-d1)
    g = math.exp(-q * T) * n(d1) / (S * v * math.sqrt(T)); vega = S * math.exp(-q * T) * n(d1) * math.sqrt(T)
    th_c = -S * math.exp(-q * T) * n(d1) * v / (2 * math.sqrt(T)) - r * K * math.exp(-r * T) * N(d2) + q * S * math.exp(-q * T) * N(d1)
    th_p = -S * math.exp(-q * T) * n(d1) * v / (2 * math.sqrt(T)) + r * K * math.exp(-r * T) * N(-d2) - q * S * math.exp(-q * T) * N(-d1)
    return dict(d1=d1, d2=d2, call=c, put=p, dc=math.exp(-q * T) * N(d1), dp=-math.exp(-q * T) * N(-d1), gamma=g, vega=vega,
                th_c=th_c, th_p=th_p, rho_c=K * T * math.exp(-r * T) * N(d2), rho_p=-K * T * math.exp(-r * T) * N(-d2))

def iv(target, kind, S, K, T, r, q):
    lo, hi = 1e-6, 5.0
    for _ in range(200):
        mid = (lo + hi) / 2
        if bsm(S, K, T, r, q, mid)[kind] > target: hi = mid
        else: lo = mid
    return (lo + hi) / 2

print('Hull 15.6 (S42 K40 r10% v20% T0.5):', bsm(42, 40, 0.5, 0.10, 0, 0.20))
print('Hull 19.1 (S49 K50 r5% v20% T20/52):', bsm(49, 50, 20 / 52, 0.05, 0, 0.20))
print('Hull 17.1 (S930 K900 r8% q3% v20% T2/12):', bsm(930, 900, 2 / 12, 0.08, 0.03, 0.20))
d = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'data/market-defaults.json'))
S = float(d['spot']['line']['price']); s = float(d['rate']['line']['price'])
r = 365 * math.log(1 + s / 100 / 360)
print('defaults: S', S, 'sofr', s, 'r_cc', r)
m = bsm(S, 730, 30 / 365, r, 0, 0.20)
print('page default (K730, 30d, v20%, q0):', m)
print('iv of call 15.00:', iv(15.0, 'call', S, 730, 30 / 365, r, 0))
print('straddle breakevens:', 730 - (m['call'] + m['put']), 730 + (m['call'] + m['put']))
