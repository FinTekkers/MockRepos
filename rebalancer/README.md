# rebalancer

A standalone, offline **starter project** for drift-band rebalancing: an
**illustrative (synthetic) account** of five stocks and ETFs plus cash,
valued on recorded FinTekkers closes, its drift from target weights against
an absolute or relative band, and a whole-share trade list, either a full
rebalance to target or cash-flow only (invest the spare cash, sell nothing),
with a cash buffer and a minimum trade size. The page shows current against
target, drift bars, the proposed trades and the weights after them. It is
not a copy of a live fintekkers.org page. It is a starting point that
follows the same layout and rules as the other folders: recorded data, a
mock gRPC backend, and a SvelteKit page, with no database and no network
access at run or test time.

The logic is deliberately small: plain functions in
`web/src/lib/rebal/rebalance.ts`, with an **"Extend here"** note saying
what a real implementation would add.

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
| Web app (the page) | http://127.0.0.1:5205/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50082 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

On the page:

- **As of** values the same holdings and cash at any month-end close from
  31 Oct 2025, or at the last close (4 Dec 2026, the default).
- **Full rebalance / Cash-flow only** picks the trade mode.
- **Absolute / Relative** and **Band** set the band: ±2, 3, 5 or 10
  weight points, or ±10, 20, 25 or 50% of the target weight.
- **Cash buffer** (0, 1, 2 or 5% of the account) and **Min trade** ($0,
  $100, $500 or $1,000).
- The defaults come from `data/targets.json`: relative ±25%, 1% buffer,
  $500 minimum.
- A **summary** gives the account value and cash, and which assets (if
  any) are outside their band.
- **Current vs target** lists shares, close, value, weight, target, drift
  in points and as a share of target, and a **drift bar** per asset with
  the band's edges as dashed ticks. Rows outside the band are shaded and
  their bars are orange.
- **Proposed trades** lists side, shares, close and value, then bought,
  sold, turnover, cash after and any trades skipped as under the minimum,
  then the **weights after the trades**. In full mode with nothing outside
  its band, the page says so and offers "Show the full rebalance anyway".

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (prices on a date, drift and bands, both trade modes, rounding, buffer, minimum trade, validators), the mock services (in-process), reads over loopback gRPC (the services and the page's server load) with figures checked against an independent Python computation, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record the closes in `data/`. This needs the live services and is the only command allowed to leave loopback. `RECORD_OUT=dir` writes somewhere else. |

## The starter logic (`web/src/lib/rebal/`)

| File | What it does |
| --- | --- |
| `rebalance.ts` | `pricesOn`, `monthEnds`, `breaches`, `tickersOf`, `snapshot` (values, weights, drift, breaches), `needsRebalance`, `proposeTrades` (full or cash-flow). |
| `inputs.ts` | `parseAccount`, `parseSettings`: the validators for `data/account.json` and `data/targets.json`. |
| `DriftBar.svelte` | One drift bar with the band's edges. |
| `types.ts`, `format.ts` | Shared types and display helpers. |

**Method and simplifications:**

- **Weights** are fractions of the whole account, holdings plus cash, at
  the as-of close (the last close on or before the date).
- **Targets** (`data/targets.json`) are fractions of the invested part and
  sum to 1. With a cash buffer b, asset i's effective target is
  target_i × (1 − b) and cash's is b.
- **Drift** = weight − effective target. A **band** is breached when
  |drift| > band (absolute, in weight points) or |drift| / target > band
  (relative). A relative band is tighter for small targets: on the default
  date NVDA's −3.46 points is −35% of its 9.9% target and breaches ±25%,
  while AAPL's +3.37 points (+22.7%) does not; an absolute ±5 points
  catches neither. A holding with no target breaches as soon as it is held.
- **Full rebalance** (offered when any asset breaches): every asset back
  to its effective target, not just the breached ones.
  - Shares = (target value − value) / close; sells round to the nearest
    share (never more than held), buys round down.
  - Trades worth less than the minimum are dropped.
  - If the buys would leave less cash than the buffer, buys are cut one
    share at a time from the asset furthest above its target value.
- **Cash-flow only:** nothing is sold.
  - The cash above the buffer goes to the underweight assets, each in
    proportion to its shortfall from target value (all of every shortfall
    when the cash covers them), rounded down to whole shares.
  - Leftover cash then buys one share at a time of the asset with the
    largest remaining shortfall whose close fits.
  - Buys under the minimum are dropped.
- **Trades** are whole shares at the as-of close, with no commissions,
  spreads or taxes, so the account's value does not change.
- **Not included:** rebalancing only to the band edge or only the breached
  assets, fractional shares, costs and tax-aware lot selection,
  withdrawals in cash-flow mode, several accounts, drift history, and an
  order file for the trades. These are listed under "Extend here" in
  `rebalance.ts`.

## Offline: enforced, not just documented

The setup is the same as in `portfolio-performance/` and `sigma-moves/`.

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
  - The IBM Plex fonts come from `@fontsource/*` in `node_modules`. The
    drift bars are inline SVG, so there is no chart library at all.
  - There are no CDNs, analytics or Google Fonts.
  - The servers bind to 127.0.0.1 only.

## Layout

```
data/            recorded closes, the illustrative account and targets (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (copied unchanged)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions (copied unchanged)
  src/server.ts    grpc-js wiring (copied; default port 50082)
  test/            semantics tests (in-process), reads over loopback, the guard
web/             SvelteKit app
  src/routes/      +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/rebal/   the starter logic (see above)
  src/lib/server/  closes.ts (gRPC reads), rebalancer.ts (the server load)
  src/tests/       rebalance and page-load tests
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder (reproduces the closes byte for byte)
  check_figures.py the independent Python check of the figures
```

## Sources and versions

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers | **1.1.77**, pinned in `package.json` (the same version as the other projects). mock-services, web and the recorder all load it through `shared/ledger.ts`. |
| `portfolio-performance/` (this repo): layout, `shared/`, `mock-services/`, `closes.ts`, the recorder, scripts, page styling, and the recorded closes | as in the repo on 7 Dec 2026 |
| FinTekkers ledger-service (Security.Search) and price-service (Price.Search) | live on the FinTekkers box, 7 Dec 2026 |

Changes from the copies:

- **`closes.ts`:** the default address is 50082, and `Close` comes from
  `$lib/rebal/types`.
- **`server.ts`, `dev.mjs`, `vite.config.ts`:** the ports are 50082 and
  5205.
- **`record.ts`:** the ticker list comes from `$lib/server/rebalancer`,
  and `RECORD_OUT` was added.
- **`services.test.ts`:** only the ticker import and labels changed.
- **`services.ts`, `store.ts`, `ledger.ts`, `offline-guard.mjs`,
  `+layout.svelte`:** unchanged apart from header comments.

## Data

| File | Contents | Source | Size |
| --- | --- | --- | --- |
| `data/securities.jsonl` | one `SecurityProto` per ticker, found by `EXCH_TICKER`: AAPL, MSFT, NVDA (equity, product type 20), XLK, SPY (ETF, 23) | portfolio-performance | 2.2 KB |
| `data/prices/<TICKER>.jsonl` | 289 `PriceProto` daily closes each, 2025-10-13 → 2026-12-04, oldest first (FinTekkers' single-stock history starts on 13 Oct 2025) | portfolio-performance | 56 KB each |
| `data/index.json` | where it came from, the window, and per ticker: uuid, row count, first and last close | portfolio-performance, plus a `copiedFrom` note | 2.2 KB |
| `data/account.json` | **illustrative, synthetic account**: 152 SPY, 352 XLK, 151 AAPL, 73 MSFT, 133 NVDA and $15,894.68 cash | hand-written | 0.8 KB |
| `data/targets.json` | **illustrative** targets SPY 40%, XLK 20%, AAPL 15%, MSFT 15%, NVDA 10%; band relative ±25%; 1% cash buffer; $500 minimum trade | hand-written | 0.5 KB |

That is about 300 KB in total.

- **The closes are real recorded data**, copied byte for byte from
  `portfolio-performance/data/`, which recorded them on 7 Dec 2026, 20:06
  UTC, through `scripts/record.ts` over gRPC (ledger-service on
  127.0.0.1:8082, price-service on 127.0.0.1:8083, no broker, no key). This
  project's recorder, run against the live services on 7 Dec 2026,
  reproduced every price file and `securities.jsonl` byte for byte.
- **The account and targets are made up.** Each file says so in its
  `_note`, and the page labels the account "Illustrative account
  (synthetic) … not a real account". The share counts are what $250,000
  split 40/20/15/15/10 bought at the recorded 13 Oct 2025 closes (whole
  shares, $894.68 left over), plus an illustrative $15,000 deposit not yet
  invested. That way the drift on the page comes from real price moves.
- **Message lines.** Each line is one message:
  `{"asOf":"2026-12-04T00:00:00Z","price":"728.080017","proto":"CAsS…"}`.
  `proto` is the data: the bytes the live service returned, base64. The
  other fields are a readable summary, and a test checks that they agree
  with `proto`.

### Recording

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

The recorder sends `closes.ts`'s own request builders to the two services
for the fixed window. It saves the messages unchanged and stops on a
truncated or warned response. It does not touch `account.json` or
`targets.json`.

## Mocked RPCs

Both RPCs are served on one port. Unimplemented RPCs return
`UNIMPLEMENTED`. The semantics are copied from `sigma-moves/`, which
follows ledger-service and price-service-rust. See that README for the
details.

- **`fintekkers.services.security_service.Security/Search`:**
  - filters are ANDed;
  - the page uses `IDENTIFIER EQUALS` with `EXCH_TICKER`;
  - it returns the latest version of each security as of `as_of`;
  - a request with no filter and no UUIDs gets `INVALID_ARGUMENT`.
- **`fintekkers.services.price_service.Price/Search`:**
  - filters: `SECURITY_ID` and `AS_OF`;
  - bounds: `as_of`, `date_range` and `horizon`, all inclusive;
  - newest first;
  - `limit`: unset gives 1,000 rows with the default-limit warning;
    values above 10,000 are clamped silently;
  - `truncated` / `row_cap` are set when more rows matched;
  - an unsupported filter gets `INVALID_ARGUMENT` or `UNIMPLEMENTED`.
- Errors end the stream with `call.emit("error", …)` and a gRPC status.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **47 tests pass**, with the guard loaded:
  - rebalance 18, page-load 10;
  - services 14, offline guard 5.
- **`npm run test:offline`:** 47 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:**
  - curl to fintekkers.org failed, as expected;
  - headless Chromium loaded the page with **0 non-loopback requests, 0
    failed requests and 0 console errors**;
  - the default view showed $286,706.06 with $15,894.68 cash (5.54%),
    "rebalance: NVDA outside ±25% of target", five drift bars, and the
    trades below; cash-flow mode, the absolute band ("all within ±5 pts",
    no trades) and the 30 Jun 2026 case all matched the tests;
  - at 390 px wide the page did not scroll sideways.
- **Independent check:** `python3 scripts/check_figures.py data` is a
  separate plain-Python implementation of the rules above, reading the
  JSON files and the summary prices. `page-load.test.ts` agrees with it
  (drift to 1e-6 points, cash and weights to 1e-5):

  | As of, band, buffer, minimum, mode | Breaches | Trades | Cash after |
  | --- | --- | --- | --- |
  | 4 Dec 2026, ±25% of target, 1%, $500, full | NVDA | buy 3 SPY, sell 28 AAPL, buy 21 MSFT, buy 71 NVDA (buy 1 XLK skipped) | $4,089.29 |
  | same, cash-flow only | NVDA | buy 2 SPY, 13 MSFT, 41 NVDA | $2,897.31 |
  | 4 Dec 2026, ±5 pts | none | (no rebalance needed) | |
  | 4 Dec 2026, no buffer, no minimum, full | NVDA | buy 5 SPY, 4 XLK, sell 27 AAPL, buy 22 MSFT, 73 NVDA | $916.40 |
  | 30 Jun 2026, ±3 pts, 2%, $1,000, full | XLK, MSFT | buy 2 SPY, sell 50 XLK, buy 42 MSFT, buy 10 NVDA | $6,283.67 |

- **Invariants on the recorded data:** at every month-end, in both modes,
  the account's value is unchanged by the trades, cash never ends below
  the buffer, and cash-flow mode never sells. With no buffer and no
  minimum, every asset ends within one share's value of its target.
- **Small cases worked by hand** are in `rebalance.test.ts`: weights and
  scaled targets on a $1,000 account, absolute vs relative bands on the
  same drift, rounding (sell 3, buy 10), trimming buys to the cash
  available, the buffer, a skipped small trade, selling out an untargeted
  holding, proportional cash-flow allocation (×2/3) and the one-share
  top-up.
