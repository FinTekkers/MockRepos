# price-validation

A standalone, offline **starter project** for price data quality: a set of
checks on daily price series (stale, missing business days, zero or
negative, spikes, bid/ask inversion, duplicate rows, and a whole-source
outage), with an exception list by severity, a per-series chart with the
flagged points, and editable thresholds. It is not a copy of a live
fintekkers.org page. It is a starting point that follows the same layout and
rules as the other folders: recorded data, a mock gRPC backend, and a
SvelteKit page, with no database and no network access at run or test time.

The logic is deliberately small: plain functions in
`web/src/lib/pv/checks.ts`, with an **"Extend here"** note saying what a
real implementation would add.

## Why: this happened in production

From **27 Nov 2026** FedInvest published **END OF DAY = 0 on every row** of
its daily Treasury price file. The FinTekkers loader of the time skipped
zero prices, so it **silently stored nothing** for the day: no error, no
warning, just no prices. market-data-inputs MDI-183 (6 Dec 2026) changed
the loader to store FedInvest's BUY/SELL quotes when END OF DAY is 0, to
backfill from 27 Nov, and to warn when most of a day lacks an end-of-day
price.

The page reproduces that day as a clearly labelled **synthetic** case (see
[The synthetic case](#the-synthetic-fedinvest-case-27-nov-2026)), and the
recorded data still shows the pattern on **4 Dec 2026**: all 464
percent-of-par (FedInvest Treasury) prices stored that day have bid and ask
but no price (checked read-only in the price database on 7 Dec), and the source-outage rule
flags it.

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
| Web app (the page) | http://127.0.0.1:5202/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50079 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

The page shows:

- a **scenario** switch: the data as recorded, or one of the two synthetic
  variants of 27 Nov (each labelled SYNTHETIC on the button, in the note
  under it, and on every exception it causes);
- the **thresholds**, editable: stale after N unchanged days (3), spike
  above k σ (5), the σ window (20 returns), the outage share (0.5) and the
  as-of date (5 Dec 2026). The checks rerun in the browser as you type;
- a summary count per severity;
- the **exception list**, sorted by severity and then newest first, with
  a filter per severity. Clicking a series or source opens its chart;
- the **per-series chart**: price, plus bid and ask where stored, with
  flagged points as markers (colour and symbol by severity) and missing
  days and source outages shaded.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (the rules on hand-made series), the mock services (in-process), reads over loopback gRPC (the services and the page's server load, with the exception list on the recorded data), and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/prices` and `data/securities.jsonl`. This needs the live services and is the only command allowed to leave loopback. |
| `python3 scripts/check_exceptions.py` | The independent Python check of the exception list (see Verification). |

## The starter logic (`web/src/lib/pv/`)

| File | What it does |
| --- | --- |
| `checks.ts` | `checkStale`, `checkMissing`, `checkNonPositive`, `checkSpike` (with `logReturns`, `stdev`), `checkBidAsk`, `checkDuplicate`, `checkSourceOutage`, and `runChecks`, which runs them all and sorts the result. Also `thresholdProblems` for the edited thresholds. |
| `calendars.ts` | `isExpected` / `expectedDays`: which days a series should have a price on (SIFMA, NYSE, weekdays, daily). |
| `scenarios.ts` | The recorded and two synthetic scenarios: `applyScenario`, `markScenario`. |
| `charts.ts` | The per-series Plotly spec as plain data. |
| `types.ts`, `format.ts` | Shared types and display helpers. |

**The rules.** Every rule reads only rows dated on or before the as-of
date. Dates are UTC calendar dates (`YYYY-MM-DD`).

| Rule | Flags | Severity |
| --- | --- | --- |
| Stale | N or more consecutive priced days repeating one price ("unchanged for N days"). Days with no price neither break nor extend the run. | medium; high from 2N |
| Missing | Expected days, from the series' first row to as-of, with no row; and rows with bid/ask but no price. Consecutive days of one kind become one exception. | no row: high, critical from 3 days (the feed stopped); quotes only: medium |
| Zero / negative | A price, bid or ask at or below 0. | critical |
| Spike | \|log return\| > k × σ, where σ is the sample standard deviation of the `window` returns before the day. Returns are between consecutive positive prices. | medium; high above 2k σ |
| Bid / ask | Where both quotes exist: bid > ask (inverted: e.g. the loader swapped BUY and SELL), or bid = ask (locked). | inverted: high; locked: low |
| Duplicate | More than one row for a date. The other rules use the last one. | identical: low; different values: high |
| Source outage | On one day, of the series from one source that expect the day (and have started), the share with no row, no price, or a price ≤ 0 is above the outage share. Needs at least two such series. | critical |

**Calendars** (`data/calendars.json`, hand-written): FedInvest follows the
SIFMA bond-market holidays (NYSE's list plus Columbus Day and Veterans Day),
SPY the NYSE holidays, BTCUSD trades every day, and EUR/USD is expected on
every weekday.

**Simplifications:**

- One set of thresholds for every series. A 52-week bill accretes
  smoothly, so its σ is tiny and the 3-day return over Thanksgiving
  (25 → 27 Nov) shows up as a 5.4σ spike. Per-series or per-asset-class
  thresholds are the first thing to add.
- The spike window includes earlier flagged returns, and a single bad
  print usually flags twice (out and back).
- FedInvest's BUY and SELL are mid-day quotes and END OF DAY comes later,
  so the end-of-day price is often outside the day's bid/ask. That is not
  flagged.
- Rows on days a calendar does not expect (none in this data) are not
  flagged.
- No acknowledgement or suppression: a reviewed exception comes back on
  every run. EUR/USD's US-holiday gaps (19 Jun, 3 Jul, 7 Sep) are real gaps
  in the stored data but probably expected from that source; a
  suppression list is the natural fix.
- **Not included:** cross-source comparison (FedInvest vs a second
  Treasury price), intraday data, corporate-action awareness (a split looks
  like a spike), and storing exceptions. These are listed under "Extend
  here" in `checks.ts`.

## The synthetic FedInvest case (27 Nov 2026)

`data/synthetic/fedinvest-2026-11-27.json` is **synthetic** and says so in
its `synthetic`, `label` and `note` fields. It is a FedInvest-style
end-of-day file for 27 Nov 2026 holding only this project's four CUSIPs:

- `endOfDay` is **0** on every row, as FedInvest published it;
- `buy` and `sell` are the ask and bid FinTekkers holds for that day in
  `data/prices/*.jsonl` (FinTekkers stores SELL as bid and BUY as ask).

It is not a copy of the real FedInvest file. The page builds two scenarios
from it:

| Scenario | What changes | What the checks say |
| --- | --- | --- |
| Synthetic: as published | The four 27 Nov rows become price 0 with the file's quotes. | 4 × zero / negative (critical) and a FedInvest outage on 27 Nov (critical): 25 exceptions in all. |
| Synthetic: as the loader stored it | The four 27 Nov rows are removed: the loader stored nothing. | 4 × missing (high) and a FedInvest outage on 27 Nov (critical): 25 in all. Without the missing and outage rules this day is invisible. |

Rows a scenario adds carry `synthetic: true`, and every exception on the
feed's day for that source is marked synthetic (highlighted in the table).
The recorded scenario contains no synthetic data.

## Offline: enforced, not just documented

The setup is the same as in `sigma-moves/` and `var-calculator/`.

- **Guard:** `shared/offline-guard.mjs` (copied unchanged) patches
  `net.Socket#connect`, `dns.lookup`, `dns.promises.lookup`, every
  `dns.resolve*` and `fetch`. Anything other than 127.0.0.0/8, ::1 or
  localhost throws `OfflineViolation`. It is loaded:
  - by vitest (`setupFiles`);
  - in both processes `npm run dev` starts (`NODE_OPTIONS=--import`);
  - by the mock server itself.

  `mock-services/test/offline-guard.test.ts` checks that the guard works.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  runs the suite in a loopback-only namespace. It tries `unshare -rn`
  first. On the FinTekkers box, unprivileged user namespaces are blocked by
  AppArmor, so it falls back to `sudo -n unshare -n` and then drops back to
  the calling user.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - The IBM Plex fonts come from `@fontsource/*` and Plotly from
    `plotly.js-dist`, all in `node_modules`.
  - There are no CDNs, analytics or Google Fonts.
  - The servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages, calendars, the synthetic case (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (copied from var-calculator)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions (copied from var-calculator)
  src/server.ts    grpc-js wiring (copied; default port 50079)
  test/            semantics tests (in-process), reads over loopback, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/pv/      the starter logic (pure functions, see above)
  src/lib/server/  closes.ts (gRPC reads), validation.ts (the series list and the server load)
  src/components/  PlotlyChart.svelte (from var-calculator)
  src/tests/       checks and page-load tests
scripts/
  dev.mjs             starts mock-services and web together, guard loaded
  test-offline.sh     npm test in a loopback-only network namespace
  record.ts           the recorder that wrote data/prices and data/securities.jsonl
  check_exceptions.py the independent Python check of the exception list
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers | **1.1.77**, pinned in `package.json` (the same version as the other projects). mock-services, web and the recorder all load it through `shared/ledger.ts`. |
| `var-calculator/` (this repo, itself from `fx-forwards/` and `sigma-moves/`): layout, `shared/`, `mock-services/`, `closes.ts`, `PlotlyChart.svelte`, scripts, styling | as in the repo on 7 Dec 2026 |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, 7 Dec 2026 |
| market-data-inputs commit history (MDI-170, MDI-183, 41fea59): the FedInvest loader's behaviour described above | read-only, 7 Dec 2026 |

Changes from the copies:

- **`closes.ts`:** the default address is 50079, and
  `fetchClosesByIdentifier` became `fetchObservationsByIdentifier`, which
  keeps price, bid and ask (each `null` when unset) instead of throwing on
  a price with no value.
- **`server.ts`, `dev.mjs`, `vite.config.ts`:** the ports are 50079 and
  5202.
- **`PlotlyChart.svelte`:** the `PlotSpec` import path.
- **`services.ts`, `store.ts`, `ledger.ts`, `offline-guard.mjs`,
  `+layout.svelte`:** unchanged apart from header comments.

## Data

`data/prices` and `data/securities.jsonl` were recorded on 7 Dec 2026,
20:23 UTC, through `scripts/record.ts` over gRPC: ledger-service on
127.0.0.1:8082 and price-service on 127.0.0.1:8083, with no broker and no
key. The window is fixed, from 1 Jun to 5 Dec 2026.

| File | Contents | Rows | Size |
| --- | --- | --- | --- |
| `data/securities.jsonl` | one `SecurityProto` per series: 912797TM9 (T-bill, product type 1), 91282CJN2 and 91282CPJ4 (notes, 2), 912810UP1 (bond, 3) by CUSIP; SPY (23), BTCUSD (50), EUR/USD (41) by EXCH_TICKER | 7 | 4.1 KB |
| `data/prices/912797TM9.jsonl` | 52-week bill, FedInvest, 1 Jun → 4 Dec | 132 (129 days; 3 dates twice) | 29 KB |
| `data/prices/91282CJN2.jsonl`, `91282CPJ4.jsonl`, `912810UP1.jsonl` | 4.375% 2028 note, 4% 2035 note, 4.625% 2055 bond, FedInvest, 1 Jun → 4 Dec | 129 each | 28 KB each |
| `data/prices/SPY.jsonl` | daily closes, 1 Jun → 4 Dec | 131 | 29 KB |
| `data/prices/BTCUSD.jsonl` | daily closes, weekends included, 1 Jun → 5 Dec | 188 | 41 KB |
| `data/prices/EUR-USD.jsonl` | daily spot, 1 Jun → **9 Oct** (the live FX loader stopped then) | 92 | 19 KB |
| `data/index.json` | when and where it was recorded, the window, and per series: uuid, rows, rows with bid/ask, rows without a price, first and last row | | 3.7 KB |
| `data/calendars.json` | **hand-written** NYSE and SIFMA holidays for the window (reference dates, not market data) | | 0.6 KB |
| `data/synthetic/fedinvest-2026-11-27.json` | **synthetic** FedInvest-style file (see above) | 4 | 1.0 KB |

That is about 211 KB in total.

- **The prices are as FinTekkers stores them.** The recorder does not
  change them. The FedInvest rows up to 25 Nov have a price only; from
  27 Nov they also have bid and ask; on 4 Dec they have bid and ask and
  **no price**. SPY, BTCUSD and EUR/USD have a price only.
- **Message lines.** Each line is one message:
  `{"asOf":"2026-11-27T00:00:00Z","price":"99.34375","bid":"99.375","ask":"99.390625","proto":"CAsS…"}`.
  `proto` is the data: the bytes the live service returned, base64. The
  other fields are a readable summary (`null` when the field is unset), and
  a test checks that they agree with `proto`.

### Recording

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

The recorder sends `closes.ts`'s own request builders to the two services
for the fixed window. It saves the messages unchanged and stops on a
truncated or warned response. It does not touch `data/calendars.json` or
`data/synthetic/`.

## Mocked RPCs

Both RPCs are served on one port. Unimplemented RPCs return
`UNIMPLEMENTED`. The semantics are copied from `var-calculator/` and
`sigma-moves/`, which follow ledger-service and price-service-rust.

- **`fintekkers.services.security_service.Security/Search`:**
  - filters are ANDed;
  - the page uses `IDENTIFIER EQUALS` with `CUSIP` (Treasuries) or
    `EXCH_TICKER` (SPY, BTCUSD, EUR/USD), and the type must match too;
  - it returns the latest version of each security as of `as_of`;
  - a request with no filter and no UUIDs gets `INVALID_ARGUMENT`.
- **`fintekkers.services.price_service.Price/Search`:**
  - filters: `SECURITY_ID` and `AS_OF`;
  - bounds: `as_of`, `date_range` and `horizon`, all inclusive;
  - newest first; rows are returned as stored, including the bill's
    duplicate rows and the rows without a price;
  - `limit`: unset gives up to 1,000 rows with the default-limit warning;
    values above 10,000 are clamped silently;
  - `truncated` / `row_cap` are set when more rows matched;
  - an unsupported filter gets `INVALID_ARGUMENT` or `UNIMPLEMENTED`.
- Errors end the stream with `call.emit("error", …)` and a gRPC status.
- The calendars and the synthetic case are not gRPC data. The page's
  server load (`web/src/lib/server/validation.ts`) reads them from `data/`.

## What the checks find in the recorded data

With the default thresholds, as of 5 Dec 2026: **20 exceptions**
(2 critical, 3 high, 9 medium, 6 low).

| Severity | Finding |
| --- | --- |
| critical | **EUR/USD: 40 business days with nothing stored, 12 Oct – 4 Dec.** The FX loader stopped after 9 Oct. |
| critical | **FedInvest outage on 4 Dec: 4 of 4 series without an end-of-day price** (bid/ask only), the 27 Nov pattern still showing on the latest day. Each of the four is also a medium "bid/ask stored but no price". |
| high | EUR/USD missing on 19 Jun, 3 Jul and 7 Sep (US holidays; the source does not publish then). |
| medium | 91282CJN2 unchanged at 100.34375 for 4 days, 14–20 Aug. |
| medium | Spikes: SPY −4.51% on 5 Nov (5.6σ), BTCUSD +6.85% on 19 Aug (6.0σ), EUR/USD +1.20% on 30 Jul (5.0σ), and the bill's Thanksgiving accretion (5.4σ, see Simplifications). |
| low | 91282CJN2 locked (bid = ask) on 30 Nov, 2 Dec and 4 Dec. |
| low | The 52-week bill has two identical rows on 10 Jun, 29 Jul and 28 Oct (a double load). |

No bid/ask is inverted in the recorded data (the loader's BUY/SELL swap
was fixed in 41fea59 on 6 Dec); the inverted case is covered by the unit
tests.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **53 tests pass**, with the guard loaded:
  - checks 26, page-load 9;
  - services 13, offline guard 5.
- **`npm run test:offline`:** 53 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**, and the chart rendered;
  - the page showed 20 exceptions (2 critical · 3 high · 9 medium · 6 low)
    and 20 table rows; "as the loader stored it" gave 25 (3 · 7 · 9 · 6);
    "as published" with the spike k set to 4 gave 28 (7 · 3 · 12 · 6).
- **Independent check:** `python3 scripts/check_exceptions.py` is a
  plain-Python rewrite of the rules from the table above, reading the
  readable summary fields rather than the protos, with `statistics.stdev`
  for σ. Its exception list for each of the three scenarios matches
  `page-load.test.ts` line for line (severity, rule, series, date), and its
  spike z-scores (5.4, 5.6, 6.0, 5.0) and run lengths (40 days, 4 repeats)
  match the page's messages.
- **Small cases worked by hand** are in `checks.test.ts`: the Thanksgiving
  and Veterans Day calendars, stale runs at N and 2N, missing runs and the
  quotes-only kind, zero and negative fields, sample σ on a textbook set,
  a 9.75σ spike after ±1% days, inverted and locked quotes, duplicates,
  an outage at exactly and above the share, sorting, and both synthetic
  scenarios.
