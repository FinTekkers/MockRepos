"""Independent check of one ladder (python3, standard library only).

$100,000, first rung 2027, 5 rungs, equal par, on 25 Nov 2026. Written
separately from the TypeScript: it reads the readable summary fields of
data/ (not the protos), picks the rungs, builds coupon schedules, ACT/ACT
accrued interest and cash flows itself, and solves the IRR with a secant
method instead of bisection. Run: python3 scripts/verify.py
"""
import json
from datetime import date
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
D = date(2026, 11, 25)
iso = date.fromisoformat

secs = {}
for line in open(DATA / "securities.jsonl"):
    s = json.loads(line)
    secs[s["uuid"]] = s
prices = {}
for line in open(DATA / "prices" / "2026-11-25.jsonl"):
    p = json.loads(line)
    prices.setdefault(p["uuid"], float(p["price"]))  # first listing wins

def eom(d):
    nxt = date(d.year + (d.month == 12), d.month % 12 + 1, 1)
    return (nxt - d).days == 1

def months_back(m, k, end_of_month):
    y, mo = divmod(m.year * 12 + m.month - 1 - 6 * k, 12)
    mo += 1
    last = [31, 29 if y % 4 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1]
    return date(y, mo, last if end_of_month else min(m.day, last))

def schedule(s):
    """(previous coupon date, [(date, amount per 100)])"""
    m = iso(s["maturityDate"])
    if s["productType"] == 1:
        return iso(s["issueDate"]), [(m, 100.0)]
    k, dates, e = 0, [], eom(m)
    d = m
    while d > D:
        dates.insert(0, d)
        k += 1
        d = months_back(m, k, e)
    c = s["coupon"] / 2
    return d, [(x, c + (100 if x == m else 0)) for x in dates]

def street_yield(s, clean):
    prev, flows = schedule(s)
    if s["productType"] == 1:
        days = (flows[0][0] - D).days
        return (100 - clean) / clean * 365 / days  # all rungs here are coupons
    acc = s["coupon"] / 2 * (D - prev).days / (flows[0][0] - prev).days
    w = (flows[0][0] - D).days / (flows[0][0] - prev).days
    return secant(lambda y: sum(a / (1 + y / 2) ** (w + k) for k, (_, a) in enumerate(flows)) - clean - acc, 0.03, 0.06)

def secant(f, a, b):
    fa, fb = f(a), f(b)
    for _ in range(200):
        c = b - fb * (b - a) / (fb - fa)
        a, fa, b, fb = b, fb, c, f(c)
        if abs(fb) < 1e-10:
            break
    return b

usable = []
for u, price in prices.items():
    s = secs.get(u)
    if not s or iso(s["maturityDate"]) <= D or iso(s["issueDate"]) > D:
        continue
    if price == 100 and (D - iso(s["issueDate"])).days <= 14:
        continue
    usable.append((s, price))

rungs = []
for y in range(2027, 2032):
    target = date(y, 11, 25)
    cands = [(abs((iso(s["maturityDate"]) - target).days), -street_yield(s, p), s["cusip"], s, p)
             for s, p in usable if iso(s["maturityDate"]).year == y]
    rungs.append(min(cands)[3:])

cost_per_100 = []
for s, p in rungs:
    prev, flows = schedule(s)
    acc = 0 if s["productType"] == 1 else s["coupon"] / 2 * (D - prev).days / (flows[0][0] - prev).days
    cost_per_100.append(p + acc)
par = int(100000 / (sum(cost_per_100) / 100) // 100 * 100)
cost = par * sum(cost_per_100) / 100

flows = {}
for s, _ in rungs:
    for d, a in schedule(s)[1]:
        flows[d] = flows.get(d, 0) + par * a / 100
irr = secant(lambda y: -cost + sum(a / (1 + y / 2) ** (2 * (d - D).days / 365) for d, a in flows.items()), 0.04, 0.05)
by_year = {}
for d, a in flows.items():
    by_year[d.year] = by_year.get(d.year, 0) + a

print("rungs:", " ".join(f"{s['cusip']} ({s['maturityDate']})" for s, _ in rungs))
print(f"par per rung {par}  cost {cost:.2f}  leftover {100000 - cost:.2f}  IRR {irr * 100:.6f}%")
print("cash by year:", {y: round(a, 2) for y, a in sorted(by_year.items())})
