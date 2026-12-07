#!/usr/bin/env python3
"""Independent check of the normaliser's conversions (see README, Verification).

Plain Python, no shared code: fractions for the 32nds, zoneinfo for the
time zones, and the published check-digit rules. Prints what the API should
return for the samples' key values; tests/units.test.ts and
tests/normalize.test.ts assert the same numbers.

    python3 scripts/check_conversions.py
"""
from datetime import datetime, timezone
from fractions import Fraction
from zoneinfo import ZoneInfo


def from32(q):
    handle, rest = q.split("-")
    ticks, extra = int(rest[:2]), rest[2:]
    eighths = 4 if extra == "+" else int(extra or 0)
    return int(handle) + Fraction(ticks * 8 + eighths, 256)


def utc(local, zone):
    d = datetime.fromisoformat(local).replace(tzinfo=ZoneInfo(zone))
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def char(c):
    return int(c) if c.isdigit() else ord(c) - 55


def isin_check(first11):
    digits = "".join(str(char(c)) for c in first11)
    total = 0
    for i, ch in enumerate(reversed(digits)):
        v = int(ch) * (2 if i % 2 == 0 else 1)
        total += v - 9 if v > 9 else v
    return (10 - total % 10) % 10


print("32nds:")
for q in ["99-16", "99-16+", "99-162", "99-317", "99-14+", "99-07", "93-162", "89-16+", "89-12"]:
    f = from32(q)
    print(f"  {q:8} = {f} = {float(f)!r}")
print("UTC:")
for local, zone in [("2026-12-04 16:59:30", "America/New_York"), ("2026-12-05 06:30:00", "Asia/Tokyo"),
                    ("2026-12-04 16:30:00", "Europe/London"), ("2026-12-04 17:00:00", "Europe/London"),
                    ("2026-12-04 15:45:00", "America/New_York"), ("2026-10-30 16:00:00", "America/New_York"),
                    ("2026-10-23 16:30:00", "Europe/London"), ("2026-11-01 02:30:00", "America/New_York")]:
    print(f"  {local} {zone:17} -> {utc(local, zone)}")
d = datetime(2026, 11, 1, 1, 30)
a, b = (d.replace(tzinfo=ZoneInfo("America/New_York"), fold=f).astimezone(timezone.utc) for f in (0, 1))
print(f"  2026-11-01 01:30 America/New_York is ambiguous: {a:%H:%M}Z or {b:%H:%M}Z")
print("ISIN check digits:")
for c in ["912797TM9", "91282CJN2", "91282CPJ4", "912810UP1", "78462F103", "037833100"]:
    print(f"  US{c}{isin_check('US' + c)}")
