# soma

A standalone, offline copy of **https://www.fintekkers.org/free/soma**: the
Federal Reserve SOMA Treasury holdings page (snapshot, findings, maturity
profile, Holdings over time, Maturity mix over time, Positions by CUSIP and
the code samples). It has recorded data, a mock gRPC backend and the page's
main content, with no database and no network access at run or test time.
(The live site also serves this content at `/free`; only `/free/soma` is
copied.)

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
| Web app (the page) | http://127.0.0.1:5174/ (`WEB_PORT` to change) |
| Mock gRPC server (Position) | 127.0.0.1:50052 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

The page runs at the recording time (`data/index.json` `recordedAt`), so it
shows the recorded H.4.1 week, Dec 2, 2026. `MOCK_NOW` overrides that (see
`web/src/lib/server/mock-clock.ts`). `?asOf=` works as on the live page, but
only the recorded week has holdings (see Limitations).

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the page's own (copied from ui-service, components rendered in jsdom), the mock service (in-process), one end-to-end read of the page's load over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live ledger and is the only command allowed to leave loopback. |

## Offline: enforced, not just documented

The rule: at run and test time nothing may resolve or connect to any
non-loopback address. The mock gRPC server and the web app talk over
127.0.0.1, which is allowed.

- **Guard:** `shared/offline-guard.mjs` (the same file as `sigma-moves/`)
  patches `net.Socket#connect`, `dns.lookup`, `dns.promises.lookup`, every
  `dns.resolve*`, and `fetch`. Anything other than 127.0.0.0/8, ::1 or
  localhost throws an `OfflineViolation`. It is loaded by `npm test`
  (vitest `setupFiles`), in both processes `npm run dev` / `start` spawn
  (`NODE_OPTIONS=--import`), and by the mock server itself.
  `mock-services/test/offline-guard.test.ts` checks that it blocks sockets,
  DNS and fetch, and lets loopback through.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries `unshare -rn`, then `sudo -n unshare -n` dropping back to the
  calling user (the FinTekkers box blocks unprivileged user namespaces), and
  otherwise exits 2. Pass a command to run something else offline, e.g.
  `sh scripts/test-offline.sh npm run dev`.
- **Nothing phones home:** `.npmrc` turns off npm's update notifier, funding
  and audit calls; Plotly (`plotly.js-dist`) and the IBM Plex fonts
  (`@fontsource/*`) come from `node_modules`; no CDNs, Google Fonts or
  analytics; the servers bind to 127.0.0.1 only. The page's links (New York
  Fed, `/free/tips`, the ledger-models docs) are plain anchors and load
  nothing.

## Layout

```
data/            the raw data: recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (classes, service, wrappers)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Position.Search over data/, in memory
  src/store.ts     decodes data/ at startup; the readable-summary function
  src/services.ts  Position.Search as a pure function (request in, responses out)
  src/server.ts    grpc-js wiring with the package's service definition
  test/            semantics tests (in-process), the page's load over loopback, the guard
web/             SvelteKit app: the page's main content only
  src/routes/      +page.svelte / +page.server.ts (the live route), reduced +layout.svelte
  src/lib/server/  free-soma.ts (API key removed), soma-cache.ts, soma-mix.ts (verbatim), mock-clock.ts (MockRepos)
  src/lib/free/    soma.ts, format.ts, tokenize.ts, samples/ (verbatim), charts.ts and tips.ts (trimmed)
  src/lib/         positions.ts (mock address, trimmed), decimal.ts (codec via shared/ledger.ts)
  src/components/  soma/* (verbatim), PlotlyChart, FreeCodeCard (verbatim)
  src/tests/       free-soma-* unit tests + fixtures and $app stubs (from ui-service)
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
tsconfig.json    $lib for tsx (the recorder imports the page's request builder)
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definition, wrappers | **1.1.77**, pinned in `package.json` (as in `sigma-moves/`); mock-services, web, tests and the recorder all load it through `shared/ledger.ts` |
| ui-service: page, loads, components, tests, fixtures | `8cfd92a34cd058425070a4a57fe20e8fc7a94ca2` (origin/main, 29 Nov 2026) |

There are no `.proto` files here.

### What the page calls

`+page.server.ts` → `loadFreeSoma` (`free-soma.ts`) → `searchPositions`
(`$lib/positions`) → **`fintekkers.services.position_service.Position/Search`**
on ledger-service, five times at most. Each is `somaRequest(week, fields,
measures)`: PORTFOLIO_NAME EQUALS "Federal Reserve SOMA Holdings", TRADE_DATE
LESS_THAN_OR_EQUALS the week, TRANSACTION positions, DEFAULT_VIEW, as_of the
week's 23:59:59Z.

| Search | Fields | Measures | When |
| --- | --- | --- | --- |
| week | IDENTIFIER, PRODUCT_TYPE, MATURITY_DATE | DIRECTED_QUANTITY, INFLATION_COMPENSATION | every load |
| prior (week − 364 days) | PRODUCT_TYPE, MATURITY_DATE | same | every load |
| history | TRADE_DATE, TRANSACTION_TYPE, PRODUCT_TYPE | DIRECTED_QUANTITY | cold cache (soma-cache.ts), latest week |
| mix | TRADE_DATE, PRODUCT_TYPE, MATURITY_DATE | DIRECTED_QUANTITY | after history settles, cold cache |
| probe | TRADE_DATE | DIRECTED_QUANTITY | a cached entry older than 5 minutes |

### Changes from ui-service

- **`free-soma.ts`:** every function lost its `apiKey` parameter and the
  "no key: unavailable, no call" branches; ledger-models comes through
  `shared/ledger.ts`. The searches, maths and caching are unchanged.
- **`positions.ts`:** only `searchPositions`, dialling `MOCK_GRPC_ADDR`
  (default 127.0.0.1:50052) in plaintext with grpc-auth's 64 MB message
  limits, not the broker with a key. The stream handling is unchanged.
- **`+page.server.ts`:** no key; "now" is `mockNow()` (the recording time;
  `MOCK_NOW=system` gives `new Date()`, which the tests use and fake).
- **`decimal.ts`:** the codec via `shared/ledger.ts`.
- **`charts.ts`:** trimmed to the shared helpers plus `somaHistorySpec` and
  `somaMixSpec`. **`tips.ts`:** trimmed to the `Section` type.
- **`+page.svelte`:** import paths only.
- **Layout:** no FreeNav, FreeHeader, dataset picker, request band, footer
  or Google Fonts; theme tokens, local fonts and the content column only.
- **Tests:** imports point at this layout and `shared/ledger.ts`; the
  `/free` route's cases and the API-key tests ("reads FT_HOMEPAGE_API_KEY",
  "with no key …", `/free`'s dataset id) were removed; file paths resolve
  from the project folder. Each changed file says so at the top.

## Data

Recorded on 3 Dec 2026, 15:52 UTC, from ledger-service on the FinTekkers box
(127.0.0.1:8082). The H.4.1 week is **Dec 2, 2026**; the prior week Dec 3,
2025. These are the ledger's **aggregated answers to the page's own
searches**, not SOMA's transactions (the raw transaction history is far
bigger than anything the page reads).

| File | Contents | Size |
| --- | --- | --- |
| `data/positions/week.jsonl` | 429 `PositionProto`s, one per CUSIP held | 0.21 MB |
| `data/positions/prior.jsonl` | 324, by product type and maturity | 0.11 MB |
| `data/positions/history.jsonl` | 5,522, by trade date (2004-05-19 → 2026-12-02), transaction type and product type | 1.98 MB |
| `data/positions/mix.jsonl.gz` | 25,657, by trade date, product type and maturity (11.4 MB as plain JSON Lines) | 0.71 MB |
| `data/positions/probe.jsonl` | 1,601, by trade date | 0.33 MB |
| `data/index.json` | when and where; per search: the request (base64 and readable), the response stamp with its first-response warnings, chunk sizes, row counts | 0.26 MB |

That is 3.5 MB in total. `web/src/tests/fixtures` (0.54 MB) are
ui-service's own test fixtures.

Each line is one message, for example:

```json
{"identifier":"CUSIP 912828Z78","maturityDate":"2027-01-31","productType":"TREASURY_NOTE","directedQuantity":"22080747400","proto":"CAkSAhgBUAFY…"}
```

- `proto` is the data: base64 of the `PositionProto` bytes exactly as the
  live service returned them. The mock decodes it with
  `PositionProto.deserializeBinary`.
- The other fields are a readable summary (fields and measures by name). A
  test checks they agree with `proto`.
- **The mix file is gzipped.** As plain JSON Lines it alone is 11.4 MB
  (half of each proto is repeated `Any` type URLs), over the few-MB budget.
  It is the same JSON Lines inside (`zcat data/positions/mix.jsonl.gz |
  head`); the recorder gzips any file over 4 MB, deterministically.
- The week and prior answers carry ledger-service's warnings on their first
  response ("INFLATION_COMPENSATION unavailable for security …: applies to
  TIPS only / not applicable to cash", and for the prior week "no CPI-U …
  reading for 2025-10"). They are kept in the response stamp and sent back
  the same way. The prior week's TIPS have no INFLATION_COMPENSATION, so on
  the live page and here the year-ago column shows "—" and the year-ago
  cards are left out.

### Recording

```sh
LEDGER_ADDR=127.0.0.1:8082 npm run record
```

`scripts/record.ts` builds the five requests with the page's own
`somaRequest` and field lists, sends them straight to ledger-service with no
broker or key, and saves the returned messages unchanged. Any error, or any
warning other than the INFLATION_COMPENSATION ones, stops it, and it checks
each response echoes the request. The live page was fetched at 15:52 UTC,
the same minute.

## Mocked RPCs

- **`fintekkers.services.position_service.Position/Search`** (ledger-service
  `PositionAPIGRPCImpl.search`), only. Every other Position RPC returns
  `UNIMPLEMENTED`.
  - It answers exactly the five recorded searches; it does not aggregate.
    A request is matched on position type, view, the field and measure
    sets (any order), portfolio name, the TRADE_DATE date and the as_of
    instant.
  - As on ledger-service: no measures means DIRECTED_QUANTITY; UNKNOWN type
    and view mean TRANSACTION and DEFAULT_VIEW; responses of at most 1,000
    positions, each echoing the request; warnings on the first response
    only; closed (zero-quantity) positions are already left out of the
    recorded answers.
  - `INVALID_ARGUMENT` for: any filter other than PORTFOLIO_NAME EQUALS and
    TRADE_DATE LESS_THAN_OR_EQUALS (never ignored); a missing as_of or one
    with no `time_zone`; and any search not recorded (another portfolio,
    week, grouping or measure), naming what was asked and what is held.

## Verification (3 Dec 2026)

- **`npm test`:** 148 tests pass (126 of the page's own, copied from
  ui-service; 17 mock-service and end-to-end; 5 guard), with the guard
  loaded.
- **`npm run test:offline`:** 148 pass, through the `sudo unshare -n`
  branch (`unshare -rn` is blocked by AppArmor on this box).
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed. Headless Chromium rendered both Plotly charts with the IBM Plex
  fonts and made 106 requests, **0 non-loopback and 0 failed**.
- **Figures**, compared with https://www.fintekkers.org/free/soma fetched at
  the same time (same week, Dec 2, 2026):

| Figure | Live | Mock |
| --- | --- | --- |
| Total held outright | $4.52T (4,524.8B) | same |
| Bills / notes & bonds / TIPS principal / inflation comp. | 539.9 / 3,598.3 / 277.7 / 109.0 ($B) | same |
| Composition | Notes & bonds 79.5%, Bills 11.9%, TIPS 8.5% | same |
| Year-ago column | — (no prior-week TIPS inflation compensation) | same |
| TIPS finding | $386.7B | same |
| Within a year | $1.02T, 23% | same |
| Holdings over time, latest | $4.416T on Dec 2, 2026 | same |
| Maturity mix, latest | 22.9% under 1 yr, 8.2 yrs; cards +5.6 pp, 8.2 vs 8.9 yrs, 0.0% (2014Q1) | same |
| Positions by CUSIP | 428 positions | same |

Every serialised value in the page payload was identical to the live
payload: all 1,177 Holdings over time weeks, all 91 Maturity mix quarters,
all 428 CUSIP rows, the 6 maturity buckets and their segments, the snapshot
rows and the finding cards.

## Limitations

- **One week.** Only the Dec 2, 2026 week (and its year-ago totals) is
  recorded. Picking another week with the Business date shows "Unavailable"
  for the snapshot, findings, maturity profile and positions, as the live
  page does for a failed search; Holdings over time and the Maturity mix
  still render, cut from the recorded whole history, as on the live page.
- The page's dev server is a SvelteKit 2 / Svelte 4 app; ui-service is
  Kit 1 / Svelte 3. The copied code runs unchanged on both.
