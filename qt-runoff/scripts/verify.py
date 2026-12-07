#!/usr/bin/env python3
"""Independent check of the runoff (README: Verification). Not part of the app.

Reads only data/positions.jsonl's readable summary fields and
data/assumptions.json, not the protos and not the TypeScript code, and
rebuilds the 24-month path with a cumulative formulation instead of the
app's month-by-month loop: holdings at the end of month k = start minus the
sum of min(maturing, cap) over months 1..k; bills at the end of month k =
start bills minus bills matured so far plus billsShare × everything
reinvested so far. Prints the path for several caps as JSON;
web/src/tests/runoff-load.test.ts holds the numbers it printed.

  python3 scripts/verify.py
"""
import json, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
DATA = os.path.join(ROOT, "data")
as_of = json.load(open(os.path.join(DATA, "index.json")))["asOf"]
share = json.load(open(os.path.join(DATA, "assumptions.json")))["reinvestment"]["billsShare"]
BILLS, COUPONS = {"TBILL"}, {"TREASURY_NOTE", "TREASURY_BOND", "TIPS", "TREASURY_FRN"}

y, m = int(as_of[:4]), int(as_of[5:7])
months = [f"{(y * 12 + m - 1 + i) // 12}-{(y * 12 + m - 1 + i) % 12 + 1:02d}" for i in range(24)]
start_b = start_c = 0.0
mat = {k: [0.0, 0.0] for k in months}  # bills, coupons
for line in open(os.path.join(DATA, "positions.jsonl")):
    p = json.loads(line)
    t, d, face = p["productType"], p["maturityDate"], float(p.get("DIRECTED_QUANTITY") or 0)
    if t not in BILLS | COUPONS or not d or d <= as_of:
        continue
    if t in BILLS: start_b += face
    else: start_c += face
    if d[:7] in mat:
        mat[d[:7]][0 if t in BILLS else 1] += face

out = {"asOf": as_of, "start": {"bills": round(start_b, 2), "coupons": round(start_c, 2)},
       "maturing24": round(sum(b + c for b, c in mat.values()), 2), "byCap": {}}
for cap in (0, 5e9, 25e9, 60e9):
    path, cum_runoff, cum_b, cum_reinv, binding = [], 0.0, 0.0, 0.0, 0
    for k in months:
        b, c = mat[k]
        r = min(b + c, cap)
        binding += (b + c) > cap
        cum_runoff += r
        cum_b += b
        cum_reinv += b + c - r
        path.append((k, round(start_b + start_c - cum_runoff, 2), round(start_b - cum_b + share * cum_reinv, 2)))
    out["byCap"][str(int(cap))] = {"runoff": round(cum_runoff, 2), "end": path[-1][1], "endBills": path[-1][2],
                                   "month12": path[11], "capBinding": binding}
print(json.dumps(out, indent=1))
