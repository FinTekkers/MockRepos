#!/usr/bin/env python3
"""
Writes data/spy-holdings.json from two of SSGA's daily SPY holdings files.
Not needed to run the project: data/spy-holdings.json is committed.

  python3 scripts/convert_holdings.py [ARCHIVE_DIR]

ARCHIVE_DIR defaults to ~/data/ssga/spy-holdings (on the FinTekkers box: a
read-only archive of holdings-daily-us-en-spy-YYYY-MM-DD.xlsx.gz files, as
SSGA publishes them). Standard library only: the .xlsx is a zip of XML.

What it keeps per holding: ticker, name, CUSIP (SSGA's "Identifier"),
weight (% of the fund, as published) and shares held. SSGA's Sector column
is blank ("-") in these files, so `sector` comes from scripts/sectors.py,
which is ILLUSTRATIVE and hand-assigned (see that file). The cash line
(ticker "-", "US DOLLAR") becomes ticker "CASH".
"""
import gzip, io, json, os, sys, zipfile
import xml.etree.ElementTree as ET
from datetime import datetime

sys.path.insert(0, os.path.dirname(__file__))
from sectors import SECTORS  # noqa: E402

DATES = ["2026-11-25", "2026-12-04"]
M = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
ROOT = os.path.join(os.path.dirname(__file__), "..")


def sheet_rows(xlsx: bytes):
    z = zipfile.ZipFile(io.BytesIO(xlsx))
    strings = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).iter(M + "si"):
            strings.append("".join(t.text or "" for t in si.iter(M + "t")))
    rows = []
    for r in ET.fromstring(z.read("xl/worksheets/sheet1.xml")).iter(M + "row"):
        vals = []
        for c in r.findall(M + "c"):
            v, t = c.find(M + "v"), c.get("t")
            if t == "s":
                vals.append(strings[int(v.text)])
            elif t == "inlineStr":
                vals.append("".join(x.text or "" for x in c.iter(M + "t")))
            else:
                vals.append(v.text if v is not None else None)
        rows.append(vals)
    return rows


def snapshot(path: str):
    rows = sheet_rows(gzip.open(path).read())
    as_of = datetime.strptime(rows[2][1].replace("As of ", ""), "%d-%b-%Y").date().isoformat()
    header = rows[3]
    assert header[:8] == ["Name", "Ticker", "Identifier", "SEDOL", "Weight", "Sector", "Shares Held", "Local Currency"], header
    holdings = []
    for r in rows[4:]:
        if len(r) < 8 or not r[0] or r[1] is None or r[4] is None:
            continue
        assert r[7] == "USD", r
        ticker = "CASH" if r[1] == "-" else r[1]
        holdings.append({"ticker": ticker, "name": r[0], "cusip": r[2], "weight": float(r[4]), "shares": round(float(r[6]))})
    return as_of, holdings


def main():
    archive = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/data/ssga/spy-holdings")
    names, snaps = {}, []
    for d in DATES:
        f = f"holdings-daily-us-en-spy-{d}.xlsx.gz"
        as_of, holdings = snapshot(os.path.join(archive, f))
        assert as_of == d, (f, as_of)
        for h in holdings:
            names[h["ticker"]] = {
                "name": h["name"],
                "cusip": h["cusip"],
                "sector": "Cash" if h["ticker"] == "CASH" else SECTORS.get(h["ticker"], "Unclassified"),
            }
        snaps.append({
            "asOf": as_of,
            "sourceFile": f,
            "count": len(holdings),
            "weightSum": round(sum(h["weight"] for h in holdings), 6),
            # [ticker, weight %, shares held], in SSGA's order (largest first)
            "holdings": [[h["ticker"], h["weight"], h["shares"]] for h in holdings],
        })
    out = {
        "fund": "SPY",
        "source": "State Street (SSGA) daily SPY holdings files, archived on the FinTekkers box; weights and shares as published",
        "sectorNote": "ILLUSTRATIVE: SSGA's Sector column is blank in these files. Sectors are hand-assigned (scripts/sectors.py), not market data.",
        "names": dict(sorted(names.items())),
        "snapshots": snaps,
    }
    path = os.path.join(ROOT, "data", "spy-holdings.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as fh:
        json.dump(out, fh, separators=(",", ":"))
        fh.write("\n")
    for s in snaps:
        print(s["asOf"], s["count"], "holdings, weights sum", s["weightSum"])
    print(path, os.path.getsize(path), "bytes")


if __name__ == "__main__":
    main()
