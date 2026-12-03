# tips

A standalone, offline copy of **https://www.fintekkers.org/free/tips**:
TII 1⅞ 01/15/36 (CUSIP 91282CPU9) with its security record, FedInvest real
clean price, CPI-U readings, the worked example, the calculator and the
projected-cashflow table (valuation-service `PRESENT_VALUE_CASHFLOWS` at
CPI-U's 12-month change, sent as `TipsInput.assumed_inflation_rate`). It
has recorded data, a mock gRPC backend and the page's main content, with no
database and no network access at run or test time.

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
| Web app (the page) | http://127.0.0.1:5175/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price + Valuation) | 127.0.0.1:50053 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the page's own (copied from ui-service), the mock services (in-process), the page load end to end over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave the machine's mock. |

## Offline: enforced, not just documented

The same three layers as every project here:

- **Guard:** `shared/offline-guard.mjs` patches `net.Socket#connect`,
  `dns.lookup` / `dns.promises.lookup` / every `dns.resolve*`, and `fetch`;
  anything other than 127.0.0.0/8, ::1 or localhost throws an
  `OfflineViolation`. It is loaded by `npm test` (vitest `setupFiles`), in
  both processes `npm run dev` / `start` spawn (`NODE_OPTIONS=--import`),
  and by the mock server itself. `mock-services/test/offline-guard.test.ts`
  checks it.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries `unshare -rn`, then `sudo -n unshare -n` dropping back to the
  calling user (the FinTekkers box blocks unprivileged user namespaces),
  else exits 2. `sh scripts/test-offline.sh npm run dev` runs the app the
  same way.
- **Nothing phones home:** `.npmrc` turns off npm's notifier, funding and
  audit; the IBM Plex fonts come from `@fontsource/*`; there is no
  analytics, no CDN and no Google Fonts. The page has no chart, so no
  Plotly. The servers bind to 127.0.0.1 only.

The page's links (TreasuryDirect, the ledger-models GitHub repo) are plain
`<a href>`s; nothing is fetched unless you click them.

## Layout

```
data/            the raw data: recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (web code imports it as "$ledger")
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  Security.Search, Price.Search, Valuation.RunValuation as pure functions
  src/keys.ts      the valuation recording key (SHA-256 of the request bytes) and readable summary
  src/digest.ts    a fingerprint of a search answer, for the live-vs-mock transcript test
  src/server.ts    grpc-js wiring with the package's service definitions
  test/            semantics + replay tests (in-process), the page load over loopback, the guard
web/             SvelteKit app: the page's main content only
  src/routes/      +page.svelte / +page.server.ts (the live route), reduced +layout.svelte
  src/lib/         cpi.ts, decimal.ts, fixings.ts, security.ts (trimmed), valuation.ts (trimmed),
                   productInputs.js, grpc-auth.ts (mock: plaintext to MOCK_GRPC_ADDR)
  src/lib/server/  free-tips.ts, closes.ts (trimmed)
  src/lib/free/    tips.ts, tokenize.ts, samples/tips.{ts,py}, mock/ (test-only, as in ui-service)
  src/components/  free/TipsCalculatorDisplay.svelte, free/FreeCodeCard.svelte (verbatim)
  src/tests/       ui-service's /free/tips unit tests + fixtures
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers (`forSecurity`, `SecurityService`, `ZonedDateTime`, …) | **1.1.77**, pinned in `package.json` (same as sigma-moves); mock-services, web and the recorder all load it through `shared/ledger.ts` |
| ui-service: page, loads, components, tests | `8cfd92a34cd058425070a4a57fe20e8fc7a94ca2` (origin/main, 29 Nov 2026) |

There are no `.proto` files here. The test-only `lib/free/mock/*.ts` and the
displayed code sample `lib/free/samples/tips.ts` keep their original
ledger-models imports: the mock's are type-only, the sample is shown as
text, and `free-tips-sample-tsc.test.ts` compiles both against the pinned
package as in ui-service.

### Changes from ui-service

Each changed file says what changed at its top. In short:

- **`lib/grpc-auth.ts`** is replaced by a mock: `getServiceConnection()`
  returns the mock address with insecure credentials, and ignores the key.
  It also sets `BROKER_HOST` to the mock, so ledger-models' own
  `SecurityService` wrapper (used by `cpi.ts`) dials the mock too.
- **Imports:** every ledger-models import goes through `$ledger`
  (`shared/ledger.ts`), which exports each class as a value and as its
  instance type, so the code is otherwise unchanged. Tests that
  `vi.mock`ed a ledger-models module now mock `$ledger`.
- **`getMid()` / `setMid()` → `getPrice()` / `setPrice()`** (free-tips.ts,
  fixings.ts, valuation.ts, three test helpers): PriceProto field 10 is
  `mid` in ui-service's 1.1.64 and `price` in 1.1.77. Same bytes on the wire.
- **Trimmed:** `security.ts` to the CUSIP lookup, `valuation.ts` to the TIPS
  path (`RunTipsMeasures` and what it calls), `closes.ts` to
  `readAllPrices` and its helpers.
- **`+page.server.ts`:** no `FT_HOMEPAGE_API_KEY`; it passes a placeholder
  (not a key: the load makes no call without one) and **today = the
  recording's `today`** from `data/index.json`, so the 7-day price lookback
  keeps finding the recorded price.
- **`+page.svelte`:** component import paths only. Layout: no nav, header,
  dataset picker, request band, footer or Google Fonts.
- **Tests:** paths moved under `web/`; `free-tips-load.test.ts` runs
  ui-service's route load (env key + clock) inline; the guard test allows
  the reduced `+layout.svelte` in the route folder. Not copied:
  `free-tips-accrued-e2e.test.ts` (needs the live broker and a key; the
  loopback e2e here covers the same request path) and the signed-in
  calculator's tests (`TipsCalculator*.test.ts`, `tips-calculator-e2e`,
  `TipsValuation`, …), which the page does not use.

## Data

Recorded on 3 Dec 2026, 15:5x UTC, with the load's **today = 2 Dec 2026**
(`RECORD_TODAY=2026-12-02`). Price date **25 Nov 2026**; CPI-U through
October 2026.

Why 2 Dec: on 3 Dec FedInvest's latest price for this TIPS was 25 Nov, eight
days old, so the live page itself showed only the security section ("The
live FedInvest price is unavailable right now."). With today = 2 Dec the
same code over the same live services fills every section. The recording
day's state is reproduced too (a test runs the load with today = 3 Dec).

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | 3,179 `SecurityProto`s: everything Security.Search returned (the RATES list `cpi.ts` scans for the CPI-U series, which includes the TIPS), in the live order | 2.0 MB |
| `data/prices/TIPS-91282CPU9.jsonl` | 208 FedInvest `PriceProto`s, 2026-01-30 → 2026-11-25 | 41 KB |
| `data/prices/CPI-U-NSA-CUUR0000SA0.jsonl` | 1,365 CPI-U NSA `PriceProto`s, 1913-01 → 2026-10 | 0.32 MB |
| `data/valuation.jsonl` | 31 `ValuationRequestProto` → `ValuationResponseProto` pairs: the page's 3 calls and the calculator grid | 0.10 MB |
| `data/transcript.jsonl` | the page's 7 searches: request + fingerprint of the live answer | 3 KB |
| `data/load.json` | the page load's result over the live services | 6 KB |
| `data/index.json` | when, where, today, row counts, the grid | 1 KB |

2.4 MB in total. Each line is `{readable summary…, "proto": "<base64>"}`
(valuation lines: `key`, `label`, measures, clean price, CPI readings,
assumed inflation, quantity, `measureResults`, then `request` and
`response`). A test checks the summaries against the protos.

### The calculator grid

On the live page the calculator is display only: its inputs are disabled
and it shows the load's figures, so on load the page makes exactly three
valuation calls. The grid adds common inputs, at the page's price date
(2026-11-25), its CPI-U readings (Aug 334.98, Sep 336.94) and the $1,000
face:

| Varied input | Values | Measures |
| --- | --- | --- |
| clean price (per 100) | 95, 97, 98, 99, 100, 101, 102, 103, 105 | the main call's (REFERENCE_CPI, INDEX_RATIO, INFLATION_ADJUSTED_PRINCIPAL, MARKET_VALUE, YIELD_TO_MATURITY, PRESENT_VALUE_CASHFLOWS) and ACCRUED_INTEREST |
| assumed inflation (% a year), at the page's price 93.0625 | 0, 1, 1.5, 2, 2.3, 2.5, 3, 3.5, 4, 5 | PRESENT_VALUE_CASHFLOWS |

Any other valuation request gets `UNIMPLEMENTED` with details starting
`input not in the mock recording`, naming the measures, date, price,
inflation and quantity it asked for.

### Recording

`scripts/record.ts` runs the page's own load (`fetchFreeTips`) through a
recording proxy on loopback that forwards to ledger-service
(127.0.0.1:8082), price-service (127.0.0.1:8083) and valuation-service
(127.0.0.1:8080), with no broker and no key, so every recorded request is
one the page sends. It then runs the grid with the page's
`RunTipsMeasures`, and reads both full price histories with
`readAllPrices`, which throws on a truncated or warned response. To record
again on the box:

```sh
RECORD_TODAY=2026-12-02 npm run record   # pick a day within 7 days of the latest FedInvest price
```

## Mocked RPCs

All on one port, as the broker serves them. Unimplemented RPCs return
`UNIMPLEMENTED`; an unsupported filter is rejected, never ignored. A
`LocalTimestampProto` without `time_zone` is `INVALID_ARGUMENT`, as live.

- **`Security/Search`** (ledger-service): `IDENTIFIER EQUALS` (the CUSIP
  lookup), string `EQUALS` on `ASSET_CLASS` (the RATES scan) and
  `SECURITY_ISSUER_NAME`, `SECURITY_ID EQUALS`, `uuIds`; the latest version
  of each security as of `as_of`; matches in recorded (live) order; an empty
  request is `INVALID_ARGUMENT`.
- **`Price/Search`** (price-service-rust `src/service/grpc.rs`), as in
  sigma-moves: `SECURITY_ID` and `AS_OF` filters, `as_of` / `date_range` /
  `horizon` bounds (inclusive), newest first, unset `limit` → 1,000 with
  the "Results limited to 1000 records" warning, above 10,000 clamped,
  `truncated` + `row_cap`, `TRADE_REPORT` excluded unless asked for. The
  page relies on the default limit: its CPI-U `PRICE_HORIZON_MAX` search
  gets the newest 1,000 of 1,365 months, truncated.
- **`Valuation/RunValuation`** (valuation-service): a replay keyed by the
  SHA-256 of the request's bytes (the page's requests hold no clock or
  random field). Recorded inputs get the live response; others get
  `UNIMPLEMENTED` "input not in the mock recording". It prices nothing.

## Verification (3 Dec 2026)

- **`npm test`:** 163 tests pass with the guard loaded (106 copied from
  ui-service, 57 for the mock: data summaries, the 7 page searches replayed
  with fingerprints equal to the live answers, the 31 valuations replayed
  byte for byte, the off-grid error, and the page load over loopback gRPC
  equal to `data/load.json`).
- **`npm run test:offline`:** the same 163 pass, through the
  `sudo unshare -n` branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed; headless Chromium loaded the page (98 requests) with **0
  non-loopback and 0 failed requests**, IBM Plex fonts loaded, every
  section filled.
- **Against the live page** (https://www.fintekkers.org/free/tips, fetched
  3 Dec): all 16 security-panel fields are identical. The live page's other
  sections were unavailable that day (stale FedInvest price, above), so the
  rest is checked against the same load over the live services instead
  (`load.json`, equal field for field). Key figures (today 2 Dec):

| Figure | Mock = live services |
| --- | --- |
| As of | 2026-11-25 · CPI-U Aug 2026 and Sep 2026 |
| Real clean price | 93.0625 |
| Ref CPI / index ratio | 336.54800 / 1.03574 |
| Adjusted principal / clean value | $1,035.74 / $970.91 |
| Accrued / full value | $7.02 / $977.93 |
| Real yield / years to maturity | 2.738% / 9.15 |
| Next coupon | $9.71, January 15, 2027 |
| Projected cashflows | 20 rows, total received $1,657.51, at 3.7% (12 months to October 2026) |
