#!/usr/bin/env python3
"""
Independent check of the page's figures, in plain Python (no shared code
with the TypeScript): reads data/spy-holdings.json and the readable "price"
fields of data/prices/*.jsonl, and prints the look-through figures that
web/src/tests/page-load.test.ts asserts.

  python3 scripts/check_figures.py
"""
import json, os
from collections import defaultdict

ROOT = os.path.join(os.path.dirname(__file__), "..")
ACCOUNT = {"SPY": 400, "AAPL": 300, "MSFT": 120, "NVDA": 500}  # illustrative

h = json.load(open(os.path.join(ROOT, "data", "spy-holdings.json")))
names = h["names"]
old, new = sorted(h["snapshots"], key=lambda s: s["asOf"])
date = new["asOf"]
px = {}
for t in ACCOUNT:
    for line in open(os.path.join(ROOT, "data", "prices", f"{t}.jsonl")):
        r = json.loads(line)
        if r["asOf"][:10] == date:
            px[t] = float(r["price"])
value = {t: q * px[t] for t, q in ACCOUNT.items()}
V = sum(value.values())
print("valuation", date, "prices", px)
print("account value %.6f" % V, {t: round(v, 6) for t, v in value.items()})

direct = {t: v for t, v in value.items() if t != "SPY"}
via = defaultdict(float)
wsum = 0.0
for t, w, _ in new["holdings"]:
    via[t] += value["SPY"] * w / 100
    wsum += w / 100
via["UNALLOCATED"] = value["SPY"] * (1 - wsum)
total = defaultdict(float)
for t, v in via.items():
    total[t] += v
for t, v in direct.items():
    total[t] += v
assert abs(sum(total.values()) - V) < 1e-6
ranked = sorted(total.items(), key=lambda kv: -kv[1])
print("top 12:")
for t, v in ranked[:12]:
    print("  %-12s total %.6f  share %.10f  direct %.2f via %.6f" % (t, v, v / V, direct.get(t, 0), via.get(t, 0)))

sec = [(t, v) for t, v in ranked if t not in ("CASH", "UNALLOCATED")]
top10 = sum(v for _, v in sec[:10]) / V
hhi = sum((v / V) ** 2 for _, v in sec)
print("top-10 share %.10f  hhi %.10f  effective N %.6f  securities %d" % (top10, hhi, 1 / hhi, len(sec)))

sectors = defaultdict(float)
for t, v in total.items():
    sectors["Unallocated" if t == "UNALLOCATED" else names[t]["sector"]] += v
for s, v in sorted(sectors.items(), key=lambda kv: -kv[1]):
    print("  sector %-24s %.10f" % (s, v / V))

fw = {t: w / 100 for t, w, _ in new["holdings"]}
ov = sum(min(v / V, fw[t]) for t, v in sec if t in fw)
print("overlap %.10f" % ov)
for t in direct:
    print("  overlap line %s account %.10f fund %.8f active %.10f" % (t, total[t] / V, fw[t], total[t] / V - fw[t]))

# Weight changes 25 Nov -> 4 Dec
a = {t: (w, s) for t, w, s in old["holdings"]}
b = {t: (w, s) for t, w, s in new["holdings"]}
ch = []
for t in set(a) | set(b):
    wa, sa = a.get(t, (0, 0))
    wb, sb = b.get(t, (0, 0))
    ch.append((abs(wb - wa), t, (wb - wa) * 100, sa, sb))
ch.sort(key=lambda x: (-x[0], x[1]))
print("added", sorted(set(b) - set(a)), "removed", sorted(set(a) - set(b)))
import statistics
flow = statistics.median(b[t][1] / a[t][1] for t in a if t in b and a[t][1] > 0)
moved = sorted(t for t in a if t in b and abs(b[t][1] / a[t][1] / flow - 1) > 0.001)
print("fund flow (median share ratio) %.12f" % flow)
print("shares changed beyond flows", len(moved), moved)
print("turnover %.10f" % (sum(x[0] for x in ch) / 200))
for _, t, dbp, sa, sb in ch[:6]:
    print("  %-6s %+.6f bp  shares %d -> %d" % (t, dbp, sa, sb))
