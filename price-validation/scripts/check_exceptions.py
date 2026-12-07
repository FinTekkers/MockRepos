#!/usr/bin/env python3
"""Independent check of the page's exception list (see README, Verification).

A plain-Python rewrite of the rules in web/src/lib/pv/checks.ts, written
from the README's rule descriptions rather than translated line by line. It
reads the readable "price"/"bid"/"ask" fields of data/prices/*.jsonl (not the
protos), data/calendars.json and data/synthetic/, and prints one line per
exception for each scenario:

    python3 scripts/check_exceptions.py [data]

web/src/tests/page-load.test.ts asserts the same lines from the TypeScript.
"""
import json
import math
import statistics
import sys
from datetime import date, timedelta
from pathlib import Path

DATA = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent.parent / "data")
AS_OF = date(2026, 12, 5)
STALE, K, WINDOW, SHARE = 3, 5.0, 20, 0.5
SERIES = [  # id, file, source, calendar
    ("912797TM9", "912797TM9", "FedInvest", "SIFMA"),
    ("91282CJN2", "91282CJN2", "FedInvest", "SIFMA"),
    ("91282CPJ4", "91282CPJ4", "FedInvest", "SIFMA"),
    ("912810UP1", "912810UP1", "FedInvest", "SIFMA"),
    ("SPY", "SPY", "Yahoo equity closes", "NYSE"),
    ("BTCUSD", "BTCUSD", "Yahoo crypto closes", "daily"),
    ("EUR/USD", "EUR-USD", "FX loader", "weekdays"),
]
HOLIDAYS = json.loads((DATA / "calendars.json").read_text())["holidays"]
FEED = json.loads((DATA / "synthetic" / "fedinvest-2026-11-27.json").read_text())


def num(v):
    return None if v is None else float(v)


def load():
    out = {}
    for sid, file, source, cal in SERIES:
        rows = []
        for line in (DATA / "prices" / f"{file}.jsonl").read_text().splitlines():
            d = json.loads(line)
            rows.append({"date": date.fromisoformat(d["asOf"][:10]), "price": num(d["price"]),
                         "bid": num(d["bid"]), "ask": num(d["ask"])})
        out[sid] = {"source": source, "cal": cal, "rows": rows}
    return out


def open_on(d, cal):
    if cal == "daily":
        return True
    if d.weekday() >= 5:
        return False
    return cal == "weekdays" or d.isoformat() not in HOLIDAYS[cal]


def last_per_day(rows):
    by = {}
    for r in rows:
        if r["date"] <= AS_OF:
            by[r["date"]] = r
    return dict(sorted(by.items()))


def checks(all_series):
    out = []
    for sid, s in all_series.items():
        days = last_per_day(s["rows"])
        priced = [r for r in days.values() if r["price"] is not None and r["price"] > 0]
        # stale: N+ consecutive repeats of a price
        i = 0
        while i < len(priced):
            j = i
            while j + 1 < len(priced) and priced[j + 1]["price"] == priced[i]["price"]:
                j += 1
            if j - i >= STALE:
                out.append(("high" if j - i >= 2 * STALE else "medium", "stale", sid, priced[j]["date"], j - i))
            i = j + 1
        # missing: runs of expected days with no row / quotes only
        d, run = min(days), []
        while d <= AS_OF:
            if open_on(d, s["cal"]):
                r = days.get(d)
                kind = None if r and r["price"] is not None else ("none" if not r else (
                    "quotes" if r["bid"] is not None or r["ask"] is not None else "empty"))
                if run and run[-1][1] != kind:
                    if run[-1][1] is not None:
                        k, n = run[-1][1], len(run)
                        out.append(("medium" if k == "quotes" else "critical" if n >= 3 else "high", "missing", sid, run[-1][0], n))
                    run = []
                run.append((d, kind))
            d += timedelta(days=1)
        if run and run[-1][1] is not None:
            k, n = run[-1][1], len(run)
            out.append(("medium" if k == "quotes" else "critical" if n >= 3 else "high", "missing", sid, run[-1][0], n))
        # zero / negative
        for r in days.values():
            if any(r[k] is not None and r[k] <= 0 for k in ("price", "bid", "ask")):
                out.append(("critical", "nonPositive", sid, r["date"], None))
        # spike
        rets = [(b["date"], math.log(b["price"] / a["price"])) for a, b in zip(priced, priced[1:])]
        for n in range(WINDOW, len(rets)):
            sd = statistics.stdev(x for _, x in rets[n - WINDOW:n])
            z = abs(rets[n][1]) / sd if sd > 0 else 0
            if z > K:
                out.append(("high" if z > 2 * K else "medium", "spike", sid, rets[n][0], round(z, 1)))
        # bid / ask
        for r in days.values():
            if r["bid"] is not None and r["ask"] is not None and r["bid"] > 0 and r["ask"] > 0 and r["bid"] >= r["ask"]:
                out.append(("high" if r["bid"] > r["ask"] else "low", "bidAsk", sid, r["date"], None))
        # duplicate
        counts = {}
        for r in s["rows"]:
            if r["date"] <= AS_OF:
                counts.setdefault(r["date"], []).append((r["price"], r["bid"], r["ask"]))
        for d, vals in sorted(counts.items()):
            if len(vals) > 1:
                out.append(("low" if len(set(vals)) == 1 else "high", "duplicate", sid, d, len(vals)))
    # source outage
    sources = {}
    for sid, s in all_series.items():
        sources.setdefault(s["source"], []).append((sid, s))
    for source, group in sources.items():
        if len(group) < 2:
            continue
        mapped = [(sid, s, last_per_day(s["rows"])) for sid, s in group]
        d = min(min(days) for _, _, days in mapped)
        while d <= AS_OF:
            exp = [(sid, days) for sid, s, days in mapped if open_on(d, s["cal"]) and min(days) <= d]
            if len(exp) >= 2:
                bad = [sid for sid, days in exp if d not in days or days[d]["price"] is None or days[d]["price"] <= 0]
                if len(bad) / len(exp) > SHARE:
                    out.append(("critical", "sourceOutage", source, d, len(bad)))
            d += timedelta(days=1)
    rank = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    return sorted(out, key=lambda x: (rank[x[0]], -x[3].toordinal(), x[2], x[1]))


def scenario(base, which):
    out = {}
    for sid, s in base.items():
        rows = s["rows"]
        if s["source"] == FEED["source"] and which != "recorded":
            day = date.fromisoformat(FEED["date"])
            rows = [r for r in rows if r["date"] != day]
            row = next((r for r in FEED["rows"] if r["cusip"] == sid), None)
            if which == "published" and row:
                rows = rows + [{"date": day, "price": float(row["endOfDay"]), "bid": float(row["sell"]), "ask": float(row["buy"])}]
        out[sid] = {**s, "rows": rows}
    return out


if __name__ == "__main__":
    base = load()
    for which in ("recorded", "published", "stored"):
        xs = checks(scenario(base, which))
        print(f"== {which}: {len(xs)} exceptions")
        for sev, rule, sid, d, extra in xs:
            print(f"{sev} {rule} {sid} {d.isoformat()}" + ("" if extra is None else f" {extra}"))
