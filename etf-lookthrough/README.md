# etf-lookthrough

A standalone, offline **starter project** for ETF look-through: an
**illustrative account** that holds SPY plus AAPL, MSFT and NVDA directly,
seen through SPY's published holdings. It shows the exposure to each
underlying name (direct holding plus SPY value × weight), a sector
breakdown, top-10 concentration, the overlap between the direct holdings
and SPY, and how SPY's weights changed between two holdings dates.

This is not a copy of a live fintekkers.org page. It is a starting point
with the same layout and rules as the other folders: recorded data, a mock
gRPC backend and a SvelteKit page. It needs no database and no network
access at run or test time.

The logic is deliberately small. It is plain functions in
`web/src/lib/lookthrough/lookthrough.ts`, with an **"Extend here"** note
listing what a real implementation would add.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network**, to fetch packages from the public npm
registry. After that, every command runs offline.

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app (the page) | http://127.0.0.1:5206/ (`WEB_PORT` to change it) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50083 (`MOCK_GRPC_ADDR` to change it; the web app reads the same variable) |

What's on the page, from top to bottom:

- **The account:** each position's quantity, close, value and share. The
  quantities are invented and labelled as such.
- **Overlap callout:** the names held both directly and inside SPY, with
  the account's look-through weight against SPY's weight, and the overlap
  figure Σ min(account weight, SPY weight).
- **Exposure table:** the top 15, 30 or 100 underlying names, each split
  into direct and via SPY, plus the HHI and its effective number of
  positions.
- **Sector bars:** look-through exposure by sector. The sector labels are
  illustrative (see Data).
- **SPY weight changes:** 25 Nov to 4 Dec 2026. It lists names added and
  removed, the ten largest weight moves, and whether each move was price
  drift or a change in the share count.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: hand-worked cases, a data check of the holdings against the closes, the mock services (in-process and over loopback), the page's server load over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace where only loopback is up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | Starts one half on its own, with the guard loaded. |
| `npm run record` | Records the closes in `data/` again. It needs the live services and is the only command allowed to leave loopback. |

## The starter logic (`web/src/lib/lookthrough/`)

| File | What it does |
| --- | --- |
| `lookthrough.ts` | `valuePositions`, `lookThrough`, `sectorBreakdown`, `concentration` (top-N share, HHI, effective N), `overlapWithFund`, `weightChanges` |
| `types.ts`, `format.ts` | Shared types and display helpers |

The server side is in `web/src/lib/server/`:

- `closes.ts` reads closes over gRPC.
- `holdings.ts` reads `data/spy-holdings.json`.
- `lookthrough.ts` is the page's load. It defines the illustrative
  `ACCOUNT` and `TICKERS`.

**Method and simplifications:**

- **Look-through.** A fund position worth V adds V × wᵢ to each holding
  *i*, where wᵢ is SSGA's published weight as a fraction. Direct positions
  are added on top.
- **Unallocated weight.** SPY's published weights sum to 99.895 % on
  4 Dec (cash is its own 0.15 % line). The remaining ~0.1 % becomes one
  "Unallocated fund weight" line, so the exposures add up exactly to the
  account value.
- **One date.** Positions are priced at the closes on the latest holdings
  date (4 Dec 2026), so the prices and the weights match. The holdings are
  not drifted to any other date.
- **Concentration.** Top-10 share and the HHI are taken over securities
  only: cash and the unallocated line are left out. GOOGL and GOOG are
  counted as separate names.
- **Overlap.** Σ over names of min(account look-through weight, SPY
  weight). It is 1 when the account is SPY and 0 when nothing is shared.
  "Doubled up" is the value of the direct holdings that SPY also holds.
- **Weight changes.** Δweight in bp for every name in either snapshot.
  Creations and redemptions scale every share count by about the same
  ratio, so the median shares-after / shares-before ratio is taken as the
  fund flow. A name counts as **"shares changed"** only when its own ratio
  differs from that median by more than 0.1 %. Otherwise its weight
  change is **price drift**.
- **Not included:** drifting the holdings to a later valuation date,
  several or nested funds, mapping share classes to one issuer, licensed
  sector data, active share against a benchmark, factor exposures and
  liquidity. These are listed under "Extend here".

## Offline: enforced, not just documented

This is the same setup as `correlation-matrix/` and `sigma-moves/`.

- **Guard:** `shared/offline-guard.mjs` (copied unchanged) blocks every
  non-loopback socket, DNS lookup and fetch. It is loaded:
  - by vitest (`setupFiles`);
  - by both processes that `npm run dev` starts (`NODE_OPTIONS=--import`);
  - by the mock server itself.

  `mock-services/test/offline-guard.test.ts` checks that it works.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries `unshare -rn` first. On the FinTekkers box, AppArmor blocks that,
  so it falls back to `sudo -n unshare -n` and then drops back to the
  calling user.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - The fonts come from `@fontsource/*`.
  - The page has no charting library: the sector bars are plain HTML.
  - There are no CDNs, analytics or Google Fonts.

## Layout

```
data/            closes (recorded ledger-models messages) + SPY holdings JSON (see Data)
shared/          ledger.ts (the one ledger-models loader), offline-guard.mjs
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/{store,services,server}.ts   copied from correlation-matrix (port 50083)
  test/            services (in-process + loopback), offline guard
web/             SvelteKit app
  src/routes/      +page.svelte, +page.server.ts, reduced +layout.svelte
  src/lib/lookthrough/  the starter logic (pure functions)
  src/lib/server/  closes.ts (gRPC), holdings.ts (local file), lookthrough.ts (load)
  src/tests/       lookthrough (hand-worked), holdings-data, page-load
scripts/
  dev.mjs, test-offline.sh   as in correlation-matrix
  record.ts          records the closes (correlation-matrix's recorder, other tickers and window)
  convert_holdings.py  SSGA xlsx.gz → data/spy-holdings.json (stdlib only)
  sectors.py         the ILLUSTRATIVE hand-assigned sector labels
  check_figures.py   independent Python check of the page's figures
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm) | **1.1.77**, pinned (the same version as the other projects), loaded only through `shared/ledger.ts` |
| `correlation-matrix/` (this repo): layout, `shared/`, `mock-services/`, `closes.ts`, recorder, scripts, styling | as in the repo on 7 Dec 2026 |
| FinTekkers ledger-service (Security.Search, 127.0.0.1:8082) and price-service (Price.Search, 127.0.0.1:8083) | live on the FinTekkers box, 7 Dec 2026 |
| SSGA daily SPY holdings files, archived on the FinTekkers box under `~/data/ssga/spy-holdings/` (read-only) | the files for 25 Nov 2026 and 4 Dec 2026 |

Changes from the copied files:

- The ports are 50083 and 5206.
- `closes.ts` imports `Close` from `$lib/lookthrough/types`.
- `record.ts` uses this project's tickers and a one-year window.
- `PlotlyChart.svelte` and `plotly.js-dist` were dropped.

## Data

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | one `SecurityProto` per ticker, found by `EXCH_TICKER`: SPY (ETF, product type 23), AAPL, MSFT and NVDA (equity, 20) | 1.7 KB |
| `data/prices/{SPY,AAPL,MSFT,NVDA}.jsonl` | 255 `PriceProto` daily closes each, 1 Dec 2025 → 4 Dec 2026, oldest first | 50 KB each |
| `data/index.json` | when and where the closes were recorded, the window, and per ticker: uuid, row count, first and last close | 1.7 KB |
| `data/spy-holdings.json` | SPY holdings on **25 Nov 2026** and **4 Dec 2026** (505 lines each, cash included): ticker, weight %, shares held; names, CUSIPs and sectors once per ticker | 67 KB |

That is about 270 KB in total.

- **Closes.** Recorded on 7 Dec 2026, 20:38 UTC, by `scripts/record.ts`
  over gRPC, with no broker and no key. They are stored exactly as
  FinTekkers holds them, as JSON Lines of
  `{asOf, price, proto: <base64 PriceProto>}`. A test checks that the
  readable fields agree with `proto`.
- **Holdings.** `scripts/convert_holdings.py` reads SSGA's `.xlsx.gz`
  files with the Python standard library and keeps the weights and share
  counts exactly as published. SSGA's file has the cash line with ticker
  "-"; it becomes `CASH`. FinTekkers has **no holdings RPC yet**, so the
  holdings are **served from `data/` locally** (`web/src/lib/server/holdings.ts`
  reads the file). The mock gRPC server does not serve them.
- **Sectors are ILLUSTRATIVE, not market data.** SSGA's Sector column is
  blank ("-") in these files. The labels come from `scripts/sectors.py`,
  which the starter's author hand-assigned from general knowledge of GICS
  sectors. Three names they could not place (VMRK, VYLR and the Hologic
  CVR) are "Unclassified". Replace the labels with a licensed
  classification before relying on them.
- **The account is synthetic.** It holds 400 SPY, 300 AAPL, 120 MSFT and
  500 NVDA. The quantities are invented; only the prices and holdings are
  real data.
- **Why these tickers.** These are SPY and the three single stocks
  FinTekkers has closes for that are also SPY's three largest holdings.

## Mocked RPCs

Both RPCs are served on one port. Unimplemented RPCs return
`UNIMPLEMENTED`. The semantics are unchanged from `correlation-matrix/`
and `sigma-moves/`; see those READMEs for the details.

- **`Security/Search`:**
  - filters are ANDed (the page uses `IDENTIFIER EQUALS` with
    `EXCH_TICKER`);
  - it returns the latest version as of `as_of`;
  - an empty request gets `INVALID_ARGUMENT`.
- **`Price/Search`:**
  - filters: `SECURITY_ID` and `AS_OF`;
  - `as_of`, `date_range` and `horizon` are inclusive;
  - results come newest first;
  - an unset `limit` gives 1,000 rows and a warning;
  - values above 10,000 are clamped;
  - `truncated` / `row_cap` are set when more rows matched.
- Errors end the stream with `call.emit("error", …)`.
- **Not mocked:** holdings. FinTekkers has no such RPC; see Data.

## Verification (7 Dec 2026)

- **`npm test`:** 5 files, **51 tests pass**, with the guard loaded:
  - lookthrough (hand-worked) 19;
  - holdings-data 3;
  - page-load 9;
  - services 15;
  - offline guard 5.
- **`npm run test:offline`:** 51 tests pass, through the
  `sudo unshare -n` branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**;
  - every section rendered.
- **Holdings vs closes (independent of the look-through code):** a
  holding's weight is its market value over the fund's net assets. So for
  AAPL/MSFT and NVDA/MSFT, the weight ratio must equal the
  (shares × close) ratio on the holdings date. It matches to 5 decimals
  on both dates, using FinTekkers' closes for that same date. It does not
  match the closes of neighbouring days. This confirms both the
  conversion and that "As of 04-Dec" means the 4 Dec close
  (`holdings-data.test.ts`).
- **Hand-worked cases** are in `lookthrough.test.ts`:
  - a 3-name fund plus direct holdings, with exposures 600/300/200/100;
  - overlap 11/12;
  - HHI .25 + .0625 + 1/36 + 1/144;
  - turnover 0.20;
  - fund flow 0.99 with one real share change;
  - the unallocated line reconciling to the total.
- **Independent check:** `python3 scripts/check_figures.py` is plain
  Python with no shared code. It agrees with `page-load.test.ts` to 1e-9.
  At the 4 Dec 2026 closes (SPY 728.08, AAPL 345.87, MSFT 450.00,
  NVDA 138.81):

  | Figure | Value |
  | --- | --- |
  | Account value | $518,398.00 (SPY 56.2 %) |
  | AAPL look-through | $127,075 = $103,761 direct + $23,314 via SPY → 24.51 % (SPY weight 8.01 %) |
  | NVDA / MSFT look-through | 16.38 % / 13.39 % |
  | Top-10 share; HHI; effective N | 63.82 %; 0.1071; 9.34 (504 securities) |
  | Information Technology (illustrative labels) | 63.27 % |
  | Overlap with SPY | 64.20 % |
  | SPY 25 Nov → 4 Dec | added RKT, SN; removed AES, TECH; median share ratio 0.999859 (net redemptions); 25 share counts changed beyond that; turnover 2.35 %; largest move MSFT −56.5 bp (price drift) |
