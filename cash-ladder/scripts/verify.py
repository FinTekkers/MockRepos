#!/usr/bin/env python3
"""Independent check of the ladder (README: Verification). Not part of the app.

Reads only the readable summary fields in data/ (positions.jsonl and
securities.jsonl.gz), not the protos and not the TypeScript code, and
rebuilds the ten-year ladder a different way: instead of stepping back from
maturity, it walks every calendar month of the window and asks "is this a
coupon month for this security?" (same month-of-year as the maturity, modulo
12 / payments a year), with the payment day the maturity's day, or the month
end when the maturity is a month end. Prints totals and a few months as JSON;
web/src/tests/recorded.test.ts holds the numbers it printed.

  python3 scripts/verify.py
"""
import calendar, gzip, json, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "data")
index = json.load(open(os.path.join(DATA, "index.json")))
as_of = index["asOf"]
FREQ = {"ANNUALLY": 1, "SEMIANNUALLY": 2, "QUARTERLY": 4, "MONTHLY": 12}

terms = {}
for line in gzip.open(os.path.join(DATA, "securities.jsonl.gz"), "rt"):
    l = json.loads(line)
    for s in l["securities"]:
        terms[s["securityId"]] = s

y0, m0 = int(as_of[:4]), int(as_of[5:7])
months = [((y0 * 12 + m0 - 1 + i) // 12, (y0 * 12 + m0 - 1 + i) % 12 + 1) for i in range(120)]
ly, lm = months[-1]
until = f"{ly}-{lm:02d}-{calendar.monthrange(ly, lm)[1]:02d}"
ladder = {f"{y}-{m:02d}": [0.0, 0.0] for y, m in months}  # coupon, principal

for line in open(os.path.join(DATA, "positions.jsonl")):
    p = json.loads(line)
    t, mat = p["productType"], p["maturityDate"]
    if not mat or mat <= as_of:
        continue
    face = float(p.get("DIRECTED_QUANTITY") or 0)
    base = face + float(p.get("INFLATION_COMPENSATION") or 0) if t == "TIPS" else face
    if as_of < mat <= until:
        ladder[mat[:7]][1] += max(face, base) if t == "TIPS" else face
    if t not in ("TREASURY_NOTE", "TREASURY_BOND", "TIPS"):
        continue
    s = terms[p["securityId"]]
    n = FREQ[s["frequency"]]
    rate = float(s["coupon"])
    my, mm, md = int(mat[:4]), int(mat[5:7]), int(mat[8:10])
    eom = md == calendar.monthrange(my, mm)[1]
    for y, m in months:
        if (m - mm) % (12 // n):
            continue
        last = calendar.monthrange(y, m)[1]
        d = f"{y}-{m:02d}-{(last if eom else min(md, last)):02d}"
        if as_of < d <= mat and d > s["datedDate"]:
            ladder[d[:7]][0] += base * rate / 100 / n

coupon = sum(v[0] for v in ladder.values())
principal = sum(v[1] for v in ladder.values())
print(json.dumps({
    "asOf": as_of,
    "until": until,
    "coupon": round(coupon, 2),
    "principal": round(principal, 2),
    "months": {k: [round(v[0], 2), round(v[1], 2)] for k, v in ladder.items() if k in ("2026-12", "2027-02", "2031-08", "2036-11")},
    "largest": sorted(ladder, key=lambda k: -sum(ladder[k]))[:5],
}, indent=1))
