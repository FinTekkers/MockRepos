# corporate-bond

A standalone, offline copy of
**https://www.fintekkers.org/free/corporate-bond/crwv-2030**: the CoreWeave
9.25% senior notes due 2030 (ISIN USU2069EAA83). It shows the terms and call
schedule (text), the calculator (settlement date, accrued interest, dirty
price, yield to maturity, Macaulay and modified duration, convexity, DV01 on
$1,000,000 face), the cash flows with their present values, and the
price/yield sweep. It has the security from the ledger, recorded
valuation-service answers, a mock gRPC backend and the page's main content,
with no database and no network access at run or test time.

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
| Web app (the page) | http://127.0.0.1:5178/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Valuation) | 127.0.0.1:50056 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

`?price=` and `?tradeDate=` work as on the live page, for the inputs in
[the calculator grid](#the-calculator-grid).

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the page's own (copied from ui-service), the mock services (in-process), the page load end to end over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave loopback. |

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
  audit; Plotly comes from `plotly.js-dist` and the IBM Plex fonts from
  `@fontsource/*`, both in `node_modules`; there is no analytics, no CDN and
  no Google Fonts. The servers bind to 127.0.0.1 only.

The page's one link (the ledger-models GitHub repo) is a plain `<a href>`;
nothing is fetched unless you click it.

## Layout

```
data/            the raw data: recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (web code imports it as "$ledger")
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  Security.Search and Valuation.RunValuation as pure functions
  src/keys.ts      the valuation recording key and readable summary
  src/server.ts    grpc-js wiring with the package's service definitions
  test/            semantics + replay tests (in-process), the page load over loopback, the guard
web/             SvelteKit app: the page's main content only
  src/routes/      +page.svelte / +page.server.ts (the live route), reduced +layout.svelte
  src/lib/         decimal.ts, productInputs.js, security.ts (trimmed), valuation.ts (trimmed),
                   grpc-auth.ts (mock: plaintext to MOCK_GRPC_ADDR)
  src/lib/server/  free-corporate-bond.ts
  src/lib/free/    corporateBond.ts, charts.ts (trimmed), tokenize.ts, samples/crwv.{ts,py}
  src/components/  free/PlotlyChart, free/FreeCodeCard, free/bond/CrwvCalculator, free/bond/CrwvCharts (verbatim)
  src/tests/       ui-service's page tests + fixture (seed-crwv-2030.ts), a test-only Plotly stub
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers (`forSecurity`, `ValuationRequests`, `ZonedDateTime`, `PositionFilter`, …) | **1.1.77**, pinned in `package.json` (same as sigma-moves); mock-services, web and the recorder all load it through `shared/ledger.ts` |
| ui-service: page, load, components, tests | `8cfd92a34cd058425070a4a57fe20e8fc7a94ca2` (origin/main, 29 Nov 2026) |

There are no `.proto` files here. The displayed code samples
(`lib/free/samples/crwv.ts` / `.py`) keep their original imports: the page
imports them with `?raw` and shows them as text.

### Changes from ui-service

Each changed file says what changed at its top. In short:

- **`lib/grpc-auth.ts`** is replaced by a mock: `getServiceConnection()`
  returns the mock address with insecure credentials and ignores the key.
- **Imports:** every ledger-models import goes through `$ledger`
  (`shared/ledger.ts`); the code is otherwise unchanged. The test that
  `vi.mock`ed the valuation client module now mocks `$ledger`.
- **`setMid()` → `setPrice()`** (valuation.ts, one test): PriceProto field 10
  is `mid` in ui-service's 1.1.64 and `price` in 1.1.77. Same bytes.
- **Trimmed:** `security.ts` to the identifier lookup, `valuation.ts` to
  `RunCorporateBondMeasures` and what it calls (the broker CPI-U / FRN
  fixings fallbacks, which this bond never needs, throw instead),
  `charts.ts` to `PlotSpec` and the refit helpers `PlotlyChart` uses.
- **`+page.server.ts`:** no `FT_HOMEPAGE_API_KEY`; it passes a placeholder
  (not a key: the load makes no call without one) and **now = the
  recording's instant** from `data/index.json`, so the default trade date
  stays the recorded one (2026-12-03) after that day.
- **`+page.svelte`:** component import paths only. Layout: no nav, header,
  dataset picker, request band, footer or Google Fonts.
- **Tests:** `corporate-bond-request-shape`, `free-corporate-bond-load` and
  `free-corporate-bond-page` are copied, with paths moved under `web/`, the
  fixture `scripts/lib/seed-crwv-2030.ts` moved to `tests/fixtures/` and
  trimmed to `crwvSecurityProto` (the seed run is not page code), and three
  `vi.fn` / `Mock` type arguments in Vitest 2's form. The component tests
  get a Plotly stub (`vitest.config.ts`), because jsdom has no canvas; they
  check markup only, as in ui-service. Not copied: `seed-crwv-2030.test.ts`
  (the seed script), and the whole-explorer tests (`free-mock-guard`,
  `free-dataset-picker`), which cover other pages too.

## Data

Recorded on 3 Dec 2026 at 16:26:55 UTC, with the load's default trade date
**2026-12-03** (today in New York), settling **2026-12-04** (T+1, US_SIFMA,
from valuation-service). The live page was fetched seconds later.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | the CoreWeave 2030 `SecurityProto` Security.Search returned for the ISIN | 0.6 KB |
| `data/valuation.jsonl` | 823 `ValuationRequestProto` → `ValuationResponseProto` pairs: the page load's 23 calls and the calculator grid | 1.7 MB |
| `data/load.json` | the page load's result over the live services | 6 KB |
| `data/index.json` | when, where, now, trade date, the grid | 1 KB |

1.7 MB in total. Each valuation line is `{key, label, measures, arm, isin,
cleanPrice, tradeDate, settlement, directedQuantity, settlementDate,
measureResults, cashflows, response, request}`: `response` and `request`
are base64 of the binary messages, the rest is a readable summary. A test
checks the summaries against the protos.

The page reads no stored price: the clean price is the visitor's input
(default 81.375), so Price.Search is not called and not mocked.

### The calculator grid

On load the page makes 23 valuation calls at the given clean price and trade
date: the main call (ACCRUED_INTEREST, DIRTY_PRICE, YIELD_TO_MATURITY,
MACAULAY_DURATION, MODIFIED_DURATION, CONVEXITY, PRESENT_VALUE_CASHFLOWS on
100 face), DV01 on $1,000,000 face, and YIELD_TO_MATURITY at each of the 21
sweep prices (60 to 110 in steps of 2.5). Recorded:

| Input | Values |
| --- | --- |
| clean price (per 100) | **60 to 110 in steps of 0.125** (401 prices, including the default 81.375 and every sweep price), each with the main call and the DV01 call |
| trade date | **2026-12-03** only (the recording day's default) |
| sweep | the 21 sweep points at that trade date, shared by every price |

So `?price=` any of those 401 prices (with no `tradeDate`, or
`tradeDate=2026-12-03`) fills every section. Any other valuation request
gets `UNIMPLEMENTED` with details starting `input not in the mock
recording`, naming the measures, price, trade date, settlement convention
and quantity it asked for; the page then shows its own "Unavailable" state,
as it does when valuation-service fails. Prices match by value, so `85.0`
finds `85`.

### Recording

`scripts/record.ts` runs the page's own load (`fetchFreeCorporateBond`)
through a recording proxy on loopback that forwards to ledger-service
(127.0.0.1:8082) and valuation-service (127.0.0.1:8080), with no broker and
no key, so every recorded request is one the page sends. It then runs the
grid with the page's `RunCorporateBondMeasures` and the load's own measures
and faces. Read only. Any failed call stops it. To record again on the box:

```sh
npm run record
```

## Mocked RPCs

Both on one port, as the broker serves them. Unimplemented RPCs return
`UNIMPLEMENTED`; an unsupported filter is rejected, never ignored. A
`LocalTimestampProto` without `time_zone` is `INVALID_ARGUMENT`, as live.

- **`Security/Search`** (ledger-service): `IDENTIFIER EQUALS` (the ISIN
  lookup), plus `SECURITY_ID EQUALS`, string `EQUALS` on `ASSET_CLASS` /
  `SECURITY_ISSUER_NAME`, and `uuIds`; the latest version of each security
  as of `as_of`; an empty request is `INVALID_ARGUMENT`; one streamed
  response.
- **`Valuation/RunValuation`** (valuation-service): a replay keyed by the
  SHA-256 of the request's bytes with `asof_datetime` cleared and the clean
  price in its shortest form (`mock-services/src/keys.ts`). The page stamps
  `asof_datetime` with the clock, and valuation-service ignores it when a
  settlement convention is sent, as here (`src/engine/decoder/mod.rs`,
  `settlement_date_from_request`). Recorded inputs get the live response,
  byte for byte; others get `UNIMPLEMENTED` "input not in the mock
  recording". It prices nothing.

## Verification (3 Dec 2026)

- **`npm test`:** 78 tests pass with the guard loaded (47 copied from
  ui-service, 31 for the mock: data summaries, the full grid present, the
  823 valuations replayed byte for byte, the clock and `85.0` key rules, the
  off-grid / other-date / other-face errors, Security.Search rules, and the
  page load over loopback gRPC equal to `data/load.json`).
- **`npm run test:offline`:** the same 78 pass, through the
  `sudo unshare -n` branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed; headless Chromium loaded the page (314 requests) with **0
  non-loopback and 0 failed requests**, IBM Plex fonts loaded, both Plotly
  charts drawn. `?price=95.5` filled the calculator; `?price=81.3` showed
  "Unavailable".
- **Against the live page** (https://www.fintekkers.org/free/corporate-bond/crwv-2030,
  fetched 3 Dec 2026 16:26:59 UTC, same trade date): every tile's raw
  `data-value`, all 8 cash-flow rows (date, kind, FV, PV) and all 22 sweep
  points (price, yield, mark) are identical. Key figures:

| Figure | Live = mock |
| --- | --- |
| Trade date / settlement | 2026-12-03 / 2026-12-04 |
| Clean / dirty price | 81.375 / 81.452 |
| Accrued interest (per 100) | 0.077 |
| Yield to maturity | 16.47% |
| Macaulay / modified duration | 3.00 years / 2.78 |
| Convexity | 9.72 |
| DV01 (per $1M face) | $226.13 |
| Cash flows | 7 coupons of $46.25 and $1,000 principal on 2030-06-01 (PV $575.35) |
| Sweep | 22 points, 60 → 27.90%, 110 → 6.03%; "Your price, 81.375, yields 16.47%" |
