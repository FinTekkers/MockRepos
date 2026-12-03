# etf

A standalone, offline copy of **https://www.fintekkers.org/free/etf/spy**
and **https://www.fintekkers.org/free/etf/tqqq**. One project serves both
funds. Each page has the fund narrative, the latest shares outstanding,
shares outstanding over time, monthly AUM change (net flows vs market move)
and estimated sponsor fee revenue. All of it is built from the funds'
stored SecurityMetric series: shares outstanding, NAV per share, total net
assets and expense ratio. The project has the recorded data, a mock gRPC
backend and the page's main content. It needs no database and no network
access at run or test time.

## Run it

Requirements: Node 20 or later (tested on 22.23). **`npm install` is the
only step that may use the network**: it fetches packages from the public
npm registry. Every command after that runs offline.

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web app | http://127.0.0.1:5176/spy and http://127.0.0.1:5176/tqqq (`/` redirects to `/spy`; set `WEB_PORT` to change the port) |
| Mock gRPC server (Security + SecurityMetric) | 127.0.0.1:50054 (set `MOCK_GRPC_ADDR` to change it; the web app reads the same variable) |

The page's date (where every range ends, and the age of the latest share
count) is the recording time, read from `data/index.json`. Set
`MOCK_NOW=<date>` to use another date, or `MOCK_NOW=system` to use the
clock.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the page's own tests (copied from ui-service), the mock services (in-process), one end-to-end page load over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace where only loopback is up. |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | Starts one half on its own, with the guard loaded. |
| `npm run record` | Records `data/` again. It needs the live services and is the only command allowed to leave loopback. |

## Offline: enforced, not just documented

This works the same way as in [`sigma-moves/`](../sigma-moves/README.md):

- **Guard:** `shared/offline-guard.mjs` blocks every non-loopback socket,
  DNS lookup and fetch. It is loaded by vitest (`setupFiles`), by both
  processes that `npm run dev` starts (`NODE_OPTIONS=--import`), and by the
  mock server itself. `mock-services/test/offline-guard.test.ts` checks
  that it works.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  runs the tests with `unshare -rn`. If that is not allowed, it falls back
  to `sudo -n unshare -n` and drops back to the calling user. Pass a
  command to run something else in the namespace, e.g.
  `sh scripts/test-offline.sh npm run dev`.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - Plotly (`plotly.js-dist`) and the IBM Plex fonts (`@fontsource/*`) are
    served from `node_modules`.
  - There is no analytics and no Google Fonts.
  - Both servers bind to 127.0.0.1 only.

## Layout

```
data/            the raw data: recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (classes, services, wrappers)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search, SecurityMetric.Search + GetLatest over data/, in memory
  src/store.ts     decodes data/ at startup; one ascending series per (security, metric)
  src/services.ts  the three RPCs as pure functions
  src/server.ts    grpc-js wiring with the package's service definitions
  test/            semantics tests (in-process), the page's load over loopback, the guard
web/             SvelteKit app: the page's main content only
  src/routes/      [ticker=etf]/+page.svelte / +page.server.ts (the live route), reduced +layout.svelte
  src/params/      etf.ts (the route matcher, verbatim)
  src/lib/free/    etf.ts, etf/funds.ts (verbatim), charts.ts (trimmed), tips.ts / soma.ts (trimmed)
  src/lib/server/  free-etf.ts (API key removed), mock-clock.ts (MockRepos only)
  src/lib/         security.ts, grpc-auth.ts (cut down to what the page calls, mock address)
  src/components/  PlotlyChart, etf/EtfShares, EtfFlows, EtfFees (verbatim)
  src/tests/       free-etf-{derive,funds,load,page} tests (from ui-service)
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/, and checks the mock against live
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, `SecurityMetricService` wrapper | **1.1.77**, pinned in `package.json` (the same version as sigma-moves); mock-services, web and the recorder all load it through `shared/ledger.ts` |
| ui-service: page, load, components, tests | `8cfd92a34cd058425070a4a57fe20e8fc7a94ca2` (origin/main, 29 Nov 2026) |
| price-service-rust: SecurityMetric semantics | `545c282fef11905c8c3db6a0532eadd0d0bf6db7` (origin/main, 1 Dec 2026), `src/security_metric/grpc.rs`, `queries.rs` |

There are no `.proto` files here.

### Changes from ui-service

Each changed file says at the top what changed.

- **`free-etf.ts`:** `brokerSecurityMetricFetcher` and `loadFreeEtf` lost
  their `apiKey` parameter, and `loadFreeEtf` lost its "not configured"
  branch. ledger-models is loaded through `shared/ledger.ts`. Every
  derivation, request and message is unchanged.
- **`$lib/grpc-auth`:** only `getServiceConnection()`, with no key. It
  dials `MOCK_GRPC_ADDR` in plaintext with grpc-auth's 64 MB message
  limits.
- **`$lib/security`:** only `FetchSecurityProtoByIdentifier`, with no key.
  The request builder is exported for the recorder, and the client is
  closed when its stream ends.
- **`+page.server.ts`:** no key. "Now" is `mockNow()`.
- **`+page.svelte`:** import paths only. The route is `/[ticker=etf]`
  instead of `/free/etf/[ticker=etf]`.
- **`charts.ts`:** trimmed to the shared helpers plus `sharesSpec`,
  `flowsSpec` and `feesSpec`. **`tips.ts` / `soma.ts`:** trimmed to
  `Section` / `weekLabel`.
- **Layout:** no FreeNav, FreeHeader, request band, footer, analytics or
  Google Fonts. It keeps the theme tokens, the local fonts and the content
  column.
- **Tests:** `SecurityMetricClient` is stubbed in `shared/ledger.ts`
  instead of at its deep package path. The API-key test "an unset key
  makes every section unavailable" was removed, and the lookup and
  connection are now checked without a key. Imports point at this layout.

## Data

The data was recorded on 3 Dec 2026 at 16:15 UTC. The latest point in
every daily series is 2 Dec 2026.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | the SPY and TQQQ `SecurityProto`s that the page's own EXCH_TICKER lookup returned | 1 KB |
| `data/metrics/SPY.jsonl` | 19 `SearchSecurityMetricResponseProto`s: SHARES_OUTSTANDING 5,163 points (2006-05-31 →), NAV_PER_SHARE 5,791 (2003-12-01 →), TOTAL_NET_ASSETS 5,163 (2006-05-31 →), EXPENSE_RATIO 2 | 475 KB |
| `data/metrics/TQQQ.jsonl` | 16 messages: SHARES_OUTSTANDING, NAV_PER_SHARE and TOTAL_NET_ASSETS 4,230 points each (2010-02-09 →), EXPENSE_RATIO 6 | 363 KB |
| `data/index.json` | when and where the data was recorded; per-series message and point counts, first and last date | 2 KB |

That is 0.84 MB in total. Each line is one streamed message, exactly as the
live service returned it (up to 1,000 points each). Example:

```json
{"ticker":"SPY","metric":"SHARES_OUTSTANDING","points":1000,"first":["2006-05-31","407476510"],"last":["2010-05-19","675482116"],"proto":"CIsBEgIY…"}
```

- `proto` is the data, decoded with
  `SearchSecurityMetricResponseProto.deserializeBinary`.
- The other fields are a readable summary. A test checks that they agree
  with `proto`.

### Recording

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

The recorder is read-only and uses no broker and no key. For each fund it:

1. looks the fund up with the page's own Security.Search request;
2. searches each of the four metrics with no start date, up to the
   recording date, so the mock holds each fund's whole stored history.
   That matters for GetLatest, which can return a point from before the
   page's search range.

Before it writes anything, it sends the page's exact SecurityMetric
requests to both the live service and the mock's services over the new
data, and stops if any point differs. Those requests come from the
wrapper's `getHistory` from `searchFrom`, the EXPENSE_RATIO history from
the AUM start, and `get` on the AUM start. On 3 Dec, all 12 requests
matched point for point.

## Mocked RPCs

Both services are on one port, the way the broker serves them. Any other
RPC returns `UNIMPLEMENTED`.

- **`Security/Search`** (ledger-service): the same code as sigma-moves.
  - Filters are ANDed: IDENTIFIER, SECURITY_ID, ASSET_CLASS and
    SECURITY_ISSUER_NAME, all `EQUALS`.
  - It returns the latest version of each security as of `as_of`.
  - An empty request gets `INVALID_ARGUMENT`.
- **`SecurityMetric/Search`** (price-service-rust `grpc.rs` and
  `queries.rs`, server-streaming):
  - It returns one security's points from `start_date` to `end_date`. Both
    bounds are inclusive, and an unset bound is open. Points come back in
    ascending date order.
  - Metrics come back in request order, and a repeated metric is sent
    once.
  - Each message holds at most 1,000 points. A series with no points in
    range is sent as one message with no points.
  - Each series carries its security, its metric and a knowledge-time
    `as_of` of now (UTC).
- **`SecurityMetric/GetLatest`** (unary): one series per security (in
  request order, a repeat once), then per metric. Each series holds the
  latest point on or before `date`, or no points if there is none.
- **Errors:** these are `INVALID_ARGUMENT`, with the service's messages:
  - a missing or malformed security ID;
  - no metric, or an unknown metric;
  - a missing `date` (GetLatest) or a date that is not a real calendar
    date;
  - a start date after the end date.
- **Not implemented:** a knowledge-time `as_of` in the request returns
  `UNIMPLEMENTED`. The mock holds current values only, so it refuses the
  request rather than ignoring the field.
- The page never calls price closes (Price.Search), so that RPC is not
  mocked.

## Verification (3 Dec 2026)

- **`npm test`:** 101 tests pass, with the guard loaded.
- **`npm run test:offline`:** 101 tests pass, through the
  `sudo unshare -n` branch (`unshare -rn` is blocked by AppArmor on the
  box).
- **`npm run check`:** 0 errors. `tsc` on shared/, mock-services/ and
  scripts/ is clean.
- **`npm run dev` in a loopback-only namespace:**
  - `curl` to fintekkers.org failed, as it should.
  - Headless Chromium loaded `/spy` and `/tqqq`. Each made 103 requests:
    **0 non-loopback and 0 failed**.
  - All 3 Plotly charts rendered on each page, with the IBM Plex fonts.
- **Live comparison:** each mock page's whole load payload (`__data.json`)
  was compared with the live page's `/free/etf/<ticker>/__data.json`,
  fetched within minutes of the recording, for the same page date
  (2026-12-03). `fund`, `asOf`, `latest`, `shares`, `flows` and `fees`
  were **identical** for both funds:

| Figure | SPY (live = mock) | TQQQ (live = mock) |
| --- | --- | --- |
| Latest shares outstanding | 1,068,382,116, as of Dec 2, 2026 | 606,750,000, as of Dec 2, 2026 |
| Daily share counts / flow months / fee months | 5,163 / 277 / 248 | 4,230 / 203 / 203 |
| Dec 2026 summary | ΔAUM $5.6B = net flows −$629.4M + market move $6.2B; month-end AUM $789.2B | ΔAUM $809.4M = net flows −$203.0M + market move $1.0B; month-end AUM $31.7B |
| Dec 2026 fee (month to date, 2 days) | $4,073,196.21 | $1,368,556.11 |
| First expense ratio point | 2005-01-28 | 2010-02-05 |
