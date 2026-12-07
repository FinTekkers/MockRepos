# market-data-normalizer

A standalone, offline **starter project**: read vendor quote files in three
formats and normalise every row to a FinTekkers `PriceProto`
(`@fintekkers/ledger-models` 1.1.77), behind a small REST API. It is not a
copy of a live fintekkers.org page, and FinTekkers has no service that
ingests vendor files, so there is no gRPC backend and no UI: the same
pattern as `loan-amortization/` and `fix-parser/`.

**The formats and the sample files are synthetic.** Vendor A, B and C are
invented formats, and the quotes in `data/samples/` are invented numbers
for the examples and tests, not market data. Each sample says so in its
first line (CSV comment, JSON `synthetic`/`note`, fixed-width header).

What it does:

- **parses** each format: a CSV with bid/ask, a JSON with last/close, and a
  fixed-width file of Treasury mids in 32nds (`99-16+`);
- **converts 32nds exactly** (`99-16+` = 99.515625, `93-162` = 93.5078125),
  with integer arithmetic, never floats;
- **maps identifiers** (CUSIP, ISIN or ticker) through
  `data/identifiers.json` to the security's identifiers and FinTekkers uuid,
  checking CUSIP and ISIN check digits first;
- **normalises times to UTC** from each vendor's local time and IANA zone
  (DST included; a time that does not exist or happens twice is rejected);
- **flags stale quotes** against the file's or the request's as-of;
- **never invents a value**: `price` is set only when the vendor sent a
  single price (a mid, a close, or a last); a mid is never computed from
  bid/ask, and a missing bid or ask stays unset;
- **reports every row**: normalised, unmapped (identifier not found) or
  rejected (unparseable), each with its reason. Nothing is dropped
  silently.

The logic is plain functions in `src/normalize/`, each file with an
**"Extend here"** note.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network**, to fetch packages from the public npm
registry. After that, every command runs offline.

```sh
npm install
npm run dev        # or: npm start; REST API on http://127.0.0.1:5203 (PORT to change)
```

```sh
curl -s http://127.0.0.1:5203/formats
curl -s -X POST --data-binary @data/samples/vendor-c-treasuries.txt \
  'http://127.0.0.1:5203/normalize?format=vendor-c-fixed'
curl -s -X POST 'http://127.0.0.1:5203/normalize?format=vendor-a-csv&sample=vendor-a-quotes.csv&asOf=2026-12-05T22:00:00Z'
```

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (32nds, check digits, time zones, the three parsers, the normaliser, the proto bytes), the REST API over loopback, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | `tsc --noEmit`. |
| `python3 scripts/check_conversions.py` | The independent Python check of the conversions (see Verification). |

## Offline

This works the same way as in `sigma-moves/`, `loan-amortization/` and
`fix-parser/`:

- `shared/offline-guard.mjs` (copied unchanged) is loaded by vitest
  (`setupFiles`) and by the server that `npm run dev` starts
  (`NODE_OPTIONS=--import`); it throws on any socket, DNS lookup or fetch
  that is not loopback;
- `tests/offline-guard.test.ts` checks the guard;
- `npm run test:offline` runs the tests in a loopback-only namespace
  (`unshare -rn`, or `sudo -n unshare -n` on the FinTekkers box);
- `.npmrc` turns off npm's update notifier, funding and audit calls; the
  server binds to 127.0.0.1 only.

## Layout

```
data/
  identifiers.json   the identifier map (CUSIP / ISIN / ticker -> security)
  samples/           one SYNTHETIC file per format
shared/
  ledger.ts          the one loader for @fintekkers/ledger-models (adapted from fix-parser)
  offline-guard.mjs  blocks non-loopback network use
src/
  normalize/
    csv.ts, json.ts, fixed.ts   the three parsers -> ParsedFile (types.ts)
    formats.ts                  the format registry (GET /formats)
    thirtyseconds.ts            32nds <-> exact decimals
    identifiers.ts              check digits and the identifier lookup
    time.ts                     local time + IANA zone -> UTC
    values.ts                   decimal checks shared by the parsers
    price.ts                    ParsedFile -> PriceProtos, flags, the result rows
  api.ts, server.ts, openapi.ts the REST API on node:http
tests/               units, normalize, api, offline-guard
scripts/
  dev.mjs, test-offline.sh      as in the other projects
  check_conversions.py          the independent Python check
```

## The formats (all synthetic)

**Vendor A, `vendor-a-csv`**: end-of-day bid/ask CSV.

```
# SYNTHETIC SAMPLE: ...
# as_of=2026-12-04T22:00:00Z
id_type,id,bid,ask,bid_size,ask_size,quote_date,quote_time,time_zone
CUSIP,91282CJN2,99.203125,99.21875,5000000,5000000,2026-12-04,16:59:30,America/New_York
```

Columns are found by header name. `id_type` is CUSIP, ISIN or TICKER. Either
bid or ask may be empty (a one-sided quote), not both. Times are local in
each row's zone. `# as_of=` sets the file's as-of. Quoted fields are not
supported (the row is rejected).

**Vendor B, `vendor-b-json`**: last/close JSON.

```json
{ "asOf": "2026-12-04T21:30:00Z", "timeZone": "America/New_York", "synthetic": true,
  "quotes": [ { "ticker": "SPY", "close": "728.08", "last": "728.10", "timestamp": "2026-12-04T16:00:00-05:00" } ] }
```

Each quote names exactly one of `cusip`, `isin`, `ticker`. A timestamp with
an offset or Z is taken as written; one without is read in `timeZone`.
Values may be strings (exact) or JSON numbers (read as their shortest
decimal form, and listed under `converted`).

**Vendor C, `vendor-c-fixed`**: fixed-width Treasury mids in 32nds from a
London desk. Columns are 1-based and inclusive:

| Record | Columns |
| --- | --- |
| `H` header | 2–9 file date YYYYMMDD · 10–15 file time HHMMSS (the as-of) · 16–47 IANA zone · 48– free text |
| `D` detail | 2–10 CUSIP · 11–20 mid in 32nds, right-justified (`99-16`, `99-16+`, `99-162`) · 21–28 date · 29–34 time |
| `T` trailer | 2–7 number of D records; a mismatch or a missing trailer is reported under `problems` |

**32nds.** `H-TT` is H + TT/32; `+` adds half a 32nd; a third digit 0–7
adds that many eighths of a 32nd (`99-162` = 99 + 16.25/32). Every such
price is a whole number of 256ths, which always has a finite decimal (at
most 8 places), so the conversion is exact. More than 31 32nds, an eighth
above 7 or any other shape is rejected.

## The mapping to PriceProto

| Vendor value | PriceProto | Notes |
| --- | --- | --- |
| bid, ask | `bid`, `ask` | exact decimals as sent; a missing side stays unset |
| mid (Vendor C) | `price` | `price_source` QUOTE, `price_kind` CLOSE |
| close (Vendor B) | `price` | `price_source` MARKET, `price_kind` CLOSE |
| last (Vendor B) | `price` only when there is no close | `price_source` TRADE, `price_kind` INTRADAY; with a close it is listed as unused |
| bid/ask only (Vendor A) | `price` **unset** | a mid is never computed; `price_source` QUOTE, `price_kind` CLOSE |
| quote time + zone | `as_of` | the UTC instant, `time_zone` "UTC"; the vendor's local time and zone are in `sourceTime` |
| identifier | `security.identifiers`, `security.uuid` | every identifier the map knows for the security; the uuid when known |
| (identifier map) | `price_type` | PERCENTAGE for bonds (percent of par), ABSOLUTE otherwise |
| sizes, extra fields | (none) | listed under `unused` with the reason |

`uuid`, `version`, `valid_from` and `valid_to` are left for the price
service; every unset field is listed under `notSet` with its reason.

**Stale.** A quote more than `maxAgeHours` (default 24) older than the
as-of is flagged `stale`; one later than the as-of is flagged `afterAsOf`.
The as-of is the request's `asOf` if given, else the file's own. With
neither, the check is skipped and `problems` says so. A flagged row is
still normalised.

**Simplifications:** one max age for every asset class; one PriceProto per
row (a Vendor B close and last are not both stored); the identifier map is
a file, not a Security.Search; no quoted CSV fields; no 64ths or quarter
fractions. Each is an "Extend here" item in its file.

## REST API

| Endpoint | What it does |
| --- | --- |
| `POST /normalize?format=<id>` | The body is the vendor file, raw. Optional `asOf` (ISO with Z or offset), `maxAgeHours` (> 0), `sample` (a file from `/samples` instead of the body). Answers `{format, synthetic, asOf, asOfFrom, maxAgeHours, summary, problems, rows}`, one row per input row in file order. |
| `GET /formats` | The three formats: description, mapping, content type, sample file. |
| `GET /samples`, `GET /samples/:file` | The synthetic sample files (the second raw, with the format's content type). |
| `GET /openapi.json` | OpenAPI 3.1. |

A result row is one of:

- `normalized`: `identifier`, `security` (name, FinTekkers uuid),
  `sourceTime`, `price` (the PriceProto decoded back into readable
  fields), `proto` (the PriceProto bytes, base64), `flags`, `converted`,
  `unused`, `notSet`;
- `unmapped`: `identifier`, `reason` (not in the map, or a bad check
  digit), the parsed `values`, `raw`;
- `rejected`: `error`, `raw`.

`line` is the file line for Vendors A and C and the position in `quotes`
(from 1) for Vendor B.

Errors are JSON `{ "error": "..." }`: 400 (missing or unknown format, bad
`asOf` or `maxAgeHours`, empty body), 404, 405, 413 (body over 1 MB), and
422 when the file cannot be read as that format at all (no CSV header, not
JSON, no H record). Bad rows inside a readable file are a 200 with
`rejected` rows.

What the samples give:

| Sample | Rows | normalized | unmapped | rejected | stale |
| --- | --- | --- | --- | --- | --- |
| `vendor-a-quotes.csv` | 10 | 6 | 2 (QQQ not in the map; CUSIP 91282CJN3 bad check digit) | 2 (bid 0; time 25:00) | 1 (EUR/USD, 48 h old) |
| `vendor-b-closes.json` | 9 | 5 | 1 (GLD) | 3 (no price; two identifiers; 2:30 on 8 Mar does not exist in New York) | 1 (BTCUSD); EUR/USD `afterAsOf` |
| `vendor-c-treasuries.txt` | 7 | 5 | 1 (912828YY0, valid but not in the map) | 1 (`93-33`) | 1 (1 Dec mid) |

## Data and sources

| File | Contents | Size |
| --- | --- | --- |
| `data/identifiers.json` | 8 securities: the four Treasuries and SPY, BTCUSD, EUR/USD that `price-validation/` records, plus AAPL (no uuid, on purpose) | 2.1 KB |
| `data/samples/vendor-a-quotes.csv` | **synthetic** Vendor A file | 1.0 KB |
| `data/samples/vendor-b-closes.json` | **synthetic** Vendor B file | 1.1 KB |
| `data/samples/vendor-c-treasuries.txt` | **synthetic** Vendor C file | 0.4 KB |

- **Identifier map.** The CUSIPs and tickers are as FinTekkers holds them.
  The `fintekkersUuid` values are the FinTekkers security uuids that
  `price-validation/data/index.json` (this repo) recorded from
  ledger-service on 7 Dec 2026. The ISINs are US + CUSIP + the ISIN check
  digit; SPY's and Apple's match their published ISINs
  (US78462F1030, US0378331005). This is reference data, not prices.
- **`@fintekkers/ledger-models` 1.1.77**, pinned (the same version as the
  other projects), loaded only through `shared/ledger.ts`; `luxon` for the
  zone rules.
- **Copied from `fix-parser/`:** `shared/offline-guard.mjs`,
  `scripts/test-offline.sh` and `.npmrc` unchanged; `scripts/dev.mjs`,
  `src/server.ts`, `src/api.ts` and `shared/ledger.ts` adapted (port 5203,
  the routes, the Price messages), as noted at the top of each.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **38 tests pass**, with the guard loaded:
  units 11, normalize 16, api 6, offline guard 5.
- **`npm run test:offline`:** 38 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** `tsc --noEmit`, no errors.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed, as expected; `GET /formats` answered, and `POST /normalize` on
  the three samples gave the counts in the table above.
- **Independent check:** `python3 scripts/check_conversions.py` computes,
  with no shared code, the 32nds with `fractions` (99-16+ = 6369/64 =
  99.515625, 93-162 = 11969/128 = 93.5078125, 99-317 = 25599/256 =
  99.99609375), the UTC times with `zoneinfo` (New York 16:59:30 →
  21:59:30Z; Tokyo 06:30 on 5 Dec → 21:30Z on 4 Dec; London 16:30 BST on
  23 Oct → 15:30Z; New York 01:30 on 1 Nov is ambiguous, 05:30Z or 06:30Z)
  and the ISIN check digits. The tests assert the same values. The units
  test also round-trips every 256th of a point through 32nds and back.
