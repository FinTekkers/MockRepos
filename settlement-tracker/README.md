# settlement-tracker

A **starter project**: a settlement tracker.

It follows a book of trades from trade date to settlement: each trade's
expected settle date on a US business-day calendar, its status (PENDING,
MATCHED, SETTLED, FAILED), today's settlements, fails by age, and a
CSDR-style penalty estimate.

**The trades are synthetic** (`data/trades.json`, written by a seeded
generator), and **the penalty rates are illustrative**
(`data/penalty-rates.json`). FinTekkers has no settlement data. The only
real numbers are the reference prices that size the trades: recorded
FinTekkers closes (see Data).

There is no gRPC, because FinTekkers has no settlement service to mock. This
follows the `request/` pattern (SvelteKit, no mock server), keeping the
offline guard, `test:offline`, `.npmrc` and the README sections. The places
to build on are marked **"Extend here"** in the code.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network.**

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app | http://127.0.0.1:5201/ (`WEB_PORT` to change) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the calendar and tracker functions, the load over `data/` (with an independent penalty count), the page in jsdom, `data/` vs the generator, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up. |
| `npm run check` | `tsc` (scripts, tests, shared) and svelte-check (web). |
| `npm run web` | The web app on its own, with the guard loaded (the same as `dev`). |
| `npm run generate` | Rewrites `data/trades.json` from the generator. It makes no network calls. |

## What the page shows

As of **7 Dec 2026** (the `asOf` in `data/trades.json`):

- **Summary tiles:**
  - due today;
  - settled today;
  - failing (red when there are any);
  - upcoming;
  - estimated penalties on open fails, and on trades that settled late.
- **Fails ageing:** open fails in the buckets 1, 2–5, 6–10 and >10
  business days, with their count, value and penalty estimate, and a
  total.
- **Today's settlements:** trades expected to settle on the as-of date.
  Open trades come first, then settled ones.
- **Trades:** every trade, filterable by status, asset class, counterparty
  and text (id, CUSIP, ISIN or ticker, description). Failed rows are red
  and show the fail reason. A late settlement shows when it settled.

With the committed data, there are 78 trades:

| Status | Count |
| --- | --- |
| SETTLED | 67 |
| FAILED | 7 |
| MATCHED | 3 |
| PENDING | 1 |

| Tile | Count | Value |
| --- | --- | --- |
| Due today | 4 | $8,423,070 |
| Settled today | 2 | $3,458,445 |
| Failing | 7 | $13,092,062 |
| Upcoming | 2 | $3,059,591 |

Penalties: **$3,040.00** on open fails and $1,120.52 on late settlements.

Fails by age:

| Age (business days) | Fails | Value | Penalty |
| --- | --- | --- | --- |
| 1 | 1 | $3,502,879 | $35.03 |
| 2–5 | 1 | $364,180 | $109.25 |
| 6–10 | 1 | $685,807 | $548.65 |
| >10 | 4 | $8,539,196 | $2,347.07 |

## The starter logic

Plain functions in `web/src/lib/settlement/`, with no I/O:

- **`calendar.ts`**, copied unchanged from `trade-blotter/`. It is a US
  settlement calendar: weekends plus the Federal Reserve holidays,
  computed by rule. A holiday on a Sunday moves to Monday; one on a
  Saturday is not moved, as the Fed observes them. It provides
  `addBusinessDays`, `businessDaysBetween` and `isBusinessDay`.
- **`tracker.ts`:**
  - `expectedSettleDate`: T+1 regular way for Treasuries, corporates and
    equities (US since May 2024). A trade's own `settlementCycle` (T+2
    here) overrides it.
  - `statusOf(trade, asOf)`:
    - **SETTLED** if the trade settled on or before the as-of date;
    - else **FAILED** if its expected date is before the as-of date (a
      trade due today is not failing yet);
    - else **MATCHED** or **PENDING**, by whether it is confirmed.
  - `failDays`: the US business days d with expected < d ≤ end. The end is
    the as-of date for an open fail and the settle date for a late
    settlement. A trade due yesterday and still open is 1 day old.
  - `agingBucket`: 1, 2–5, 6–10 or >10.
  - `settlementValue`: bonds are priced per 100 face, so quantity × price
    / 100; equities quantity × price.
  - `penaltyEstimate`: value × rate (bp per day) / 10,000 × fail days.
  - `trackRows`, `summarize`, `agingTable`, `todaysSettlements` and
    `filterTrades` build the page's tiles and tables.

Server side, `web/src/lib/server/tracker-page.ts` reads both data files on
every request, so an edit shows on reload, and runs the functions.
`TRACKER_DATA_DIR` points it at another folder.

### Starter simplifications

- **One calendar** for every product. Equities really follow NYSE/DTC.
- **The penalty is a flat estimate.** It uses the trade price, not a daily
  reference price. It does not say who failed: CSDR charges the failing
  side and credits the other. It has no cash-fail rate. US trades are not
  subject to CSDR at all, so this is only a sense of scale.
- **No partial settlements, buy-ins or cancellations.**
- **The as-of date is fixed** in the data file, so the page and the tests
  agree. Change `asOf` (or regenerate) to move it.

### Extend here

- Who fails, giving penalties paid vs received; daily reference prices;
  cash-fail penalties; buy-in deadlines (`tracker.ts`).
- Partial settlement and shaping.
- Per-market calendars (`calendar.ts`).
- Feed real trades. `trade-blotter/` books transactions with trade and
  settle dates, through `Transaction.Search`.

## Offline: enforced, not just documented

- **Guard:** `shared/offline-guard.mjs` (the same file as the other
  folders) throws on any non-loopback socket, DNS lookup or fetch.
  - It is loaded by `npm test` (vitest `setupFiles`) and by the Vite
    process `npm run dev` starts (`NODE_OPTIONS=--import`).
  - `tests/offline-guard.test.ts` checks it.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries `unshare -rn`, then `sudo -n unshare -n`, dropping back to the
  calling user.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - The IBM Plex fonts come from `@fontsource/*`.
  - There are no CDNs or analytics.
  - The server binds to 127.0.0.1.

## Layout

```
data/            trades.json (SYNTHETIC), penalty-rates.json (ILLUSTRATIVE)
shared/offline-guard.mjs
web/
  src/routes/      +page.svelte, +page.server.ts, reduced +layout.svelte
  src/lib/settlement/  calendar.ts, tracker.ts, format.ts (pure)
  src/lib/server/  tracker-page.ts (the load)
  src/components/  TradeTable, AgingTable, TradeList
  src/tests/       calendar, tracker, load over data/, page (jsdom)
scripts/
  dev.mjs          starts the web app, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  generate.ts      writes data/trades.json
tests/           offline guard, data/ vs the generator
```

## Data

| File | Contents | Size |
| --- | --- | --- |
| `data/trades.json` | **SYNTHETIC.** 78 trades, trade dates 2 Nov to 7 Dec 2026. The fields are id, trade date, side, identifier, description, asset class, quantity, price, counterparty (fictional: CP-ALPHA … CP-DELTA), matched, settledOn, optional settlementCycle and failReason. It also holds the as-of date, the seed and the reference prices. | 25 KB |
| `data/penalty-rates.json` | **ILLUSTRATIVE** bp per business day: government bonds 0.1, corporate bonds 0.2, equities and ETFs 1.0. These are shaped like the CSDR table, not current rates. | 0.6 KB |

`scripts/generate.ts` (mulberry32, seed 20261221) works as follows:

- For each US business day, it picks two to four trades, each priced
  within ±1% of its security's reference price.
- Each trade then gets a lifecycle, set by where its expected settle date
  falls:
  - **Before the as-of date:** 86% settle on time, 8% settle one to three
    days late, and the rest are open fails.
  - **On the as-of date:** 40% have settled, 40% are matched and 20% are
    pending.
  - **After it:** 60% are matched and 40% are pending.
- If an ageing bucket has no fail, one fail of that age is added. With
  this seed, the 1, 2–5 and 6–10 buckets were filled that way (ST-0076 to
  ST-0078).
- `tests/data.test.ts` checks that the generator still writes the
  committed file byte for byte.

The reference prices are the only recorded numbers:

- **Treasuries:** 91282CRU7 100.03125, 91282CRT0 100.5625, 91282CRX1
  101.4375 and 912810UY2 102.375. These are FedInvest closes of 25 Nov
  2026, as recorded in `trade-blotter/data/prices.jsonl`.
- **ETFs:** SPY 728.080017 and XLK 160.809998 (4 Dec 2026), from the same
  file.
- **Read with `Price.Search` from price-service on 7 Dec 2026:**
  - AAPL 345.869995 (4 Dec);
  - CoreWeave 9.25% 2030 (USU2069EAA83) 79.027 (27 Nov).

They size the synthetic trades only.

## Verification (7 Dec 2026)

- **`npm test`:** 36 tests in 6 files pass, with the guard loaded:
  - calendar 6;
  - tracker 15;
  - load over `data/` 3;
  - page in jsdom 4;
  - `data/` 3;
  - guard 5.
- **`npm run test:offline`:** 36 pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** `tsc` is clean. svelte-check reports 0 errors and 0
  warnings.
- **Hand and second computations:**
  - Fail days worked by hand: due 24 Nov and open on 7 Dec is 8 days,
    skipping Thanksgiving; due 3 Nov is 22 days, also skipping Veterans
    Day.
  - Penalties, for example 700,000 × 1 bp × 8 = $560.
  - The open-fail penalty total from the committed data is recomputed
    straight from the raw JSON. That count uses its own weekday loop and
    a hand-typed holiday list, and it matches the tracker.
- **`npm run dev` in a loopback-only namespace**
  (`sh scripts/test-offline.sh sh <script>`):
  - the page rendered with the SYNTHETIC DATA label, the four ageing
    buckets, failing $13,092,062 and penalties $3,040.00;
  - 82 trade rows: 4 today and 78 in the list;
  - curl to www.fintekkers.org failed (no route).
