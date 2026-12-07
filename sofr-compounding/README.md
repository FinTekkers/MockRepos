# sofr-compounding

A standalone, offline **starter project** for SOFR, built on about two
years of recorded SOFR fixings. It covers:

- SOFR compounded in arrears over an interest period, plain or with a
  lookback or an observation shift;
- the 30-, 90- and 180-day SOFR Averages;
- a SOFR Index;
- a small page: pick a period and a convention, then see the daily table,
  the compounded rate and the interest on a notional.

It is not a copy of a live fintekkers.org page. It is a starting point
that follows the same layout and rules as the other folders: recorded data,
a mock gRPC backend and a SvelteKit page, with no database and no network
access at run or test time. The logic is a set of plain functions in
`web/src/lib/sofr/sofr.ts`, with an **"Extend here"** note listing what a
real implementation would add.

## Run it

You need Node 20 or later (tested on 22.23). **`npm install` is the only
step that uses the network**, to fetch packages from the public npm
registry. Every command after that runs offline.

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app (the page) | http://127.0.0.1:5185/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50062 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

On the page you set:

- the start and end dates;
- the convention: plain, lookback (no shift) or observation shift;
- the lag in business days (default 2);
- the notional (default 10,000,000).

The default period is 31 Aug – 30 Nov 2026 with an observation shift of 2.
The page shows:

- the compounded rate and the interest;
- the observation window and the compounded product Π;
- the 30-, 90- and 180-day averages and the index as of the end date;
- the daily table: date, the fixing date used, SOFR, days weighted,
  each day's factor and the cumulative product.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (calendar, compounding conventions, averages, index), the mock services in-process, the page's read and server load over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | Starts one half on its own, with the guard loaded. |
| `npm run record` | Re-records `data/`. This needs the live services and is the only command allowed to leave loopback. |

## The starter logic (`web/src/lib/sofr/sofr.ts`)

This follows the New York Fed's methodology for the SOFR Averages and
Index, and the ARRC conventions for loans and FRNs:

    rate = [ Π (1 + SOFRᵢ · nᵢ / 360) − 1 ] · 360 / d

- **i** runs over each business day of the period, plus the start date if
  the start is not a business day. A non-business day takes the
  preceding business day's fixing.
- **nᵢ** is the number of calendar days a rate applies for: up to the next
  business day or the end of the period. A Friday rate therefore counts 3
  days, or 4 over a holiday Monday.
- **d** is the number of calendar days in the period.
- **Business days are the days that have a fixing.** The recorded series
  is the calendar (US Government securities business days, as SIFMA sets
  them, Good Friday included). A period can end no later than the weekday
  after the last fixing (Mon 7 Dec 2026). Beyond that, the calendar and
  the fixings are unknown, and the page says so.

| Function | What it does |
| --- | --- |
| `compound(series, start, end, {method, lag})` | Compounds over the interest period [start, end). `plain` uses each day's own fixing. `lookback` applies each interest-period business day, with its own weight, the fixing from `lag` business days earlier. `shift` moves the whole observation period back `lag` business days, to [start − lag, end − lag); the fixings and the weights both come from that window, and d is its length. |
| `interest(notional, result)` | Notional × rate × D / 360, where D is the number of days in the interest period. |
| `sofrAverage(series, date, N)` | The N-day average published on `date`: plain compounding over the calendar window [date − N, date), which uses fixings up to the previous business day. |
| `sofrIndex(series)` | index(next) = index(day) × (1 + SOFR(day) × n / 360), **rebased to 1 on the first recorded fixing** (2 Dec 2024). |
| `rateFromIndex` | The compounded rate between two index values. |
| `roundPct` | Rounds to the NY Fed's 5 decimal places (percent) for averages. Nothing else is rounded. |

**Simplifications:**

- **No lockout and no payment delay.**
- **No document-specific rounding or floors.**
- **The index is rebased.** The published SOFR Index started at 1.0 on
  2 Apr 2018. This one starts at the first recorded fixing, so its level
  differs from the published one; only ratios between dates compare.
  Recording from 2018 would reproduce the published level (about 2,200
  rows).

## Offline: enforced, not just documented

The setup is the same as in `sigma-moves/` and `fx-forwards/`.

- **Guard.** `shared/offline-guard.mjs` is copied unchanged. It is loaded
  by vitest, by both processes that `npm run dev` starts, and by the mock
  server. `mock-services/test/offline-guard.test.ts` checks that the guard
  works.
- **Namespace.** `npm run test:offline` runs the suite in a loopback-only
  namespace. It uses `unshare -rn`, and falls back to `sudo -n unshare -n`
  on the FinTekkers box.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls;
  - fonts come from `@fontsource/*` in `node_modules`;
  - there is no chart library, CDN or analytics;
  - the servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded ledger-models messages (see Data)
shared/          ledger.ts, offline-guard.mjs (copied from fx-forwards / sigma-moves)
mock-services/   gRPC server: Security.Search + Price.Search over data/ (copied; port 50062)
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/sofr/    sofr.ts (the starter logic), format.ts, types.ts
  src/lib/server/  closes.ts (gRPC reads, from fx-forwards), sofr.ts (the server load)
  src/tests/       sofr, page-load tests
scripts/         dev.mjs, test-offline.sh, record.ts
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm) | **1.1.77**, pinned in `package.json` (the same version as the other projects); loaded only through `shared/ledger.ts` |
| `fx-forwards/` (this repo) | the layout, `shared/`, `mock-services/` and `closes.ts` (unchanged apart from the port and a type import), the scripts and the styling |
| FinTekkers ledger-service (Security.Search), price-service (Price.Search) | live on the FinTekkers box, 7 Dec 2026 |

## Data

The data was recorded on 7 Dec 2026 at 20:11 UTC by `scripts/record.ts`.
It used `closes.ts`'s own request builders over gRPC: ledger-service on
127.0.0.1:8082 and price-service on 127.0.0.1:8083, with no broker and no
key.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | the SOFR series (`SOFR_SERIES`, product type 35), found by `SERIES_ID` "SOFR" | 0.5 KB |
| `data/prices/SOFR.jsonl` | 501 `PriceProto` fixings (percent, as published by the NY Fed), 2 Dec 2024 → 4 Dec 2026, oldest first | 111 KB |
| `data/index.json` | when and where the data was recorded; uuid, row count, first and last value | 0.6 KB |

- **Message lines.** Each line is
  `{"asOf":"2026-12-04T05:00:00Z","price":"3.91","proto":"…"}`. A test
  checks that the readable fields agree with `proto`.
- **Timestamps.** Fixings are stamped at midnight New York time (04:00 or
  05:00 UTC), so the UTC date is the fixing date.
- **Completeness.** The only weekdays without a fixing are the 24 SIFMA
  holidays in the window, including Good Friday 2025 and 2026.
- **Range.** FinTekkers holds SOFR back to 2018. The recorder keeps the
  window from 2 Dec 2024 on.

## Mocked RPCs

These are copied unchanged from `fx-forwards/`. See that README and
`sigma-moves/` for the details.

- **`Security/Search`.** `IDENTIFIER EQUALS` (`SERIES_ID` "SOFR"). It
  returns the latest version as of `as_of`. An empty request gets
  `INVALID_ARGUMENT`.
- **`Price/Search`.** Supports the `SECURITY_ID` and `AS_OF` filters.
  - The `as_of`, `date_range` and `horizon` bounds are inclusive.
  - Results come newest first.
  - An unset `limit` gives 1,000 rows plus a warning; a limit above 10,000
    is clamped.
  - `truncated` and `row_cap` are set when rows are cut.
  - An unsupported filter gets `INVALID_ARGUMENT` or `UNIMPLEMENTED`.
- Errors end the stream with `call.emit("error", …)`. Every other RPC
  returns `UNIMPLEMENTED`.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **38 tests pass**, with the guard loaded:
  sofr 16, page-load 3, services 14, offline guard 5.
- **`npm run test:offline`:** 38 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**;
  - the default view showed "3.85639% compounded · interest 97,481.01 USD
    over 91 days", observed Thu 27 Aug – Wed 25 Nov 2026 (90 days, 61
    rates).
- **Independent check.** A separate Python script used `decimal` and a
  calendar-day walk that starts a new factor on each business day. It
  agrees to 13 or more significant digits, and the values are pinned in
  `sofr.test.ts`:
  - averages published Fri 4 Dec 2026: 30-day **3.93536 %**, 90-day
    **3.88915 %**, 180-day **3.78526 %**;
  - 31 Aug – 30 Nov 2026 with lag 2: plain 3.872255 %, lookback 3.858721 %,
    observation shift 3.856391 % (interest 97,481.006218 on 10 m);
  - the rebased index on 4 Dec 2026: 1.08479698.
- **By hand.** Wed 25 Nov – Tue 1 Dec 2026 (Thanksgiving in between)
  weights 3.95 % × 2 days, 3.98 % × 3 days and 4.03 % × 1 day. The test
  checks that `compound` gives exactly that product.
- **Identities.**
  - The index ratio between two dates equals plain compounding over the
    period.
  - With lag 0, lookback and shift equal plain.
  - A constant rate gives the closed form.
- **Not checked against published averages.** The NY Fed's published
  30-, 90- and 180-day SOFR Averages and its SOFR Index are not in
  FinTekkers' data. Neither the ledger nor price DB has them, and the
  recorded NY Fed fixture in market-data-inputs holds only SOFR. They were
  not fetched, so these figures **have not been compared with the
  published numbers**. To check, compare `sofrAverage(series, D, N)` with
  the NY Fed's SOFR Averages for any date D in the window.
