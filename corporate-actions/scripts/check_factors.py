#!/usr/bin/env python3
"""
Independent check of the factor table, adjusted closes, total-return index
and entitlements, in plain Python with exact fractions (no shared code with
the TypeScript). Prints the figures web/src/tests/series.test.ts asserts.

  python3 scripts/check_factors.py
"""
import json, os
from fractions import Fraction as F
from math import floor

d = json.load(open(os.path.join(os.path.dirname(__file__), "..", "data", "series.json")))
bars, actions = d["bars"], sorted(d["actions"], key=lambda a: a["exDate"])
close = {b["date"]: F(str(b["close"])) for b in bars}
dates = [b["date"] for b in bars]

def prev_close(date):
    return close[max(x for x in dates if x < date)]

rows = []
for a in actions:
    c = prev_close(a["exDate"])
    if a["kind"] == "split":
        pf, vf = 1 / F(str(a["ratio"])), F(str(a["ratio"]))
    elif a["kind"] == "spinoff":
        pf, vf = 1 - F(str(a["ratio"])) * F(str(a["spinPrice"])) / c, F(1)
    else:
        pf, vf = 1 - F(str(a["amount"])) / c, F(1)
    rows.append([a["exDate"], a["kind"], c, pf, vf])
cum = F(1)
for r in reversed(rows):
    cum *= r[3]
    r.append(cum)
for ex, kind, c, pf, vf, cu in rows:
    print("%s %-8s prev %8.2f  factor %.12f  cumulative %.12f" % (ex, kind, float(c), float(pf), float(cu)))

def factor(date):
    f = F(1)
    for ex, _, _, pf, _, _ in rows:
        if ex > date:
            f *= pf
    return f

first, last = dates[0], dates[-1]
print("first %s raw %.2f adjusted %.10f" % (first, float(close[first]), float(close[first] * factor(first))))
print("last  %s raw %.2f" % (last, float(close[last])))
print("price return %.10f  adjusted return %.10f" % (float(close[last] / close[first] - 1), float(close[last] / (close[first] * factor(first)) - 1)))

# Total return: (P_t * r + cash) / P_{t-1}
tr = F(100)
for i in range(1, len(dates)):
    r, cash = F(1), F(0)
    for a in actions:
        if a["exDate"] == dates[i]:
            if a["kind"] == "split":
                r *= F(str(a["ratio"]))
            elif a["kind"] == "spinoff":
                cash += F(str(a["ratio"])) * F(str(a["spinPrice"]))
            else:
                cash += F(str(a["amount"]))
    tr *= (close[dates[i]] * r + cash) / close[dates[i - 1]]
print("total return index %.10f" % float(tr))

# Holding: 250 shares from the first close.
shares, cash, spin = F(250), F(0), 0
for a in actions:
    if a["kind"] == "split":
        exact = shares * F(str(a["ratio"]))
        whole = floor(exact)
        cash += round((exact - whole) * close[a["exDate"]], 2)
        print("  %s split -> %d shares, cash in lieu %.2f" % (a["exDate"], whole, float((exact - whole) * close[a["exDate"]])))
        shares = F(whole)
    elif a["kind"] == "spinoff":
        exact = shares * F(str(a["ratio"]))
        spin = floor(exact)
        cash += (exact - spin) * F(str(a["spinPrice"]))
        print("  %s spin-off -> %d %s, cash in lieu %.2f" % (a["exDate"], spin, a["spinTicker"], float((exact - spin) * F(str(a["spinPrice"])))))
    else:
        cash += shares * F(str(a["amount"]))
print("final shares %d  spin shares %d  cash %.2f" % (shares, spin, float(cash)))
