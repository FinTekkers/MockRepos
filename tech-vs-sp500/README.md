# tech-vs-sp500

A standalone, offline copy of **https://www.fintekkers.org/free/tech-vs-sp500**:
tech's drawdown relative to the S&P 500, the XLK ÷ SPY ratio of daily closes
against its 252-session high, with the "Full history" and "Since 2004"
Plotly panels, the episodes deeper than 10% and the source note. It has
recorded data, a mock gRPC backend and the page's main content, with no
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
| Web app (the page) | http://127.0.0.1:5177/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50055 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the page's own (copied from ui-service), the mock services (in-process), end-to-end reads over loopback gRPC, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run mock` / `npm run web` | One half on its own, with the guard loaded. |
| `npm run record` | Re-record `data/`. This needs the live services and is the only command allowed to leave loopback. |

## Offline: enforced, not just documented

The rule: at run and test time nothing may resolve or connect to any
non-loopback address. The mock gRPC server and the web app talk over
127.0.0.1, which is allowed.

- **Guard:** `shared/offline-guard.mjs` patches `net.Socket#connect` (the
  path for http, https, http2, tls and grpc-js), `dns.lookup`,
  `dns.promises.lookup`, every `dns.resolve*`, and `fetch`. Anything other
  than 127.0.0.0/8, ::1 or localhost throws an `OfflineViolation`. It is
  loaded:
  - by `npm test` (vitest `setupFiles`);
  - in both processes `npm run dev` / `start` spawn (`NODE_OPTIONS=--import`);
  - by the mock server itself.

  `mock-services/test/offline-guard.test.ts` checks that it blocks sockets,
  DNS and fetch, and lets loopback through.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries `unshare -rn`, then `sudo -n unshare -n` (dropping back to the
  calling user), else exits 2. On the FinTekkers box unprivileged user
  namespaces are blocked by AppArmor, so it uses the sudo branch. Pass a
  command to run something else offline, e.g.
  `sh scripts/test-offline.sh npm run dev`.
- **Nothing phones home:** `.npmrc` turns off npm's update notifier, funding
  and audit calls; Vite and SvelteKit have no telemetry; Plotly
  (`plotly.js-dist`) and the IBM Plex fonts (`@fontsource/*`) come from
  `node_modules`; the servers bind to 127.0.0.1 only.

## Layout

```
data/            the raw data: recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions (request message in, response messages out)
  src/server.ts    grpc-js wiring with the package's service definitions
  test/            semantics tests (in-process), the page's read and load over loopback, the guard
web/             SvelteKit app: the page's main content only
  src/routes/      +page.svelte / +page.server.ts (the live route), reduced +layout.svelte
  src/lib/free/    techVsSp500.ts (verbatim), charts.ts (trimmed), etf.ts / tips.ts (one helper each)
  src/lib/server/  free-tech-vs-sp500.ts (API key removed), closes.ts (mock address)
  src/components/  PlotlyChart, tech/DrawdownPanel (verbatim)
  src/tests/       the page's two unit test files (from ui-service) + jest-dom setup
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers | **1.1.77**, pinned in `package.json` (as in `sigma-moves`); mock-services, web and the recorder all load it through `shared/ledger.ts` |
| ui-service: page, load, component, tests | `8cfd92a34cd058425070a4a57fe20e8fc7a94ca2` (origin/main, 29 Nov 2026) |

There are no `.proto` files here.

### Changes from ui-service

Each changed file says at the top what changed.

- **`web/src/lib/server/closes.ts`:** the same file as in `sigma-moves`
  (mock address with plaintext credentials, `FetchSecurity`'s identifier
  branch inlined, request builders exported); `Close` comes from
  `$lib/free/techVsSp500`, as in ui-service.
- **`free-tech-vs-sp500.ts` / `+page.server.ts`:** the API key parameter and
  the "not configured" branch were removed; `FetchCloses` takes only the
  ticker.
- **`+page.svelte`:** served at `/`; only the `DrawdownPanel` import path
  changed.
- **`charts.ts`:** trimmed to the shared helpers plus `drawdownSpec`.
  **`etf.ts`:** `dateLabel` only. **`tips.ts`:** the `Section` type only.
- **`free-tech-vs-sp500-page.test.ts`:** import paths; the key-unset case,
  the "nothing fetched without a key" test and the sentinel-key assertions
  were removed. `free-tech-vs-sp500-drawdown.test.ts` is verbatim.
- **Layout:** no FreeNav, FreeHeader, request band, footer, analytics or
  Google Fonts. It keeps the theme tokens, local fonts and the content column.

## Data

Recorded on 3 Dec 2026, 16:16 UTC. The latest close is 2 Dec 2026.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | the XLK and SPY `SecurityProto`s Security.Search returned | 1 KB |
| `data/prices/XLK.jsonl` | 7,029 `PriceProto`s, 1998-12-22 → 2026-12-02, oldest first | 1.4 MB |
| `data/prices/SPY.jsonl` | 8,519 `PriceProto`s, 1993-01-29 → 2026-12-02 | 1.7 MB |
| `data/index.json` | when and where it was recorded; per-ticker uuid, row count, first/last close | 1 KB |

That is 3.0 MB in total. Each line is one message, for example:

```json
{"asOf":"2026-12-02T00:00:00Z","price":"164.070007","proto":"CAsSAhgBKhIKEKSixSZ3…"}
```

`proto` is the data (base64 of the bytes the live service returned; the mock
decodes it with `PriceProto.deserializeBinary` /
`SecurityProto.deserializeBinary`). The other fields are a readable summary;
a test checks that they agree with `proto`.

### Recording

`scripts/record.ts` sends the page's own requests (the builders in
`closes.ts`) straight to ledger-service (Security, 127.0.0.1:8082) and
price-service (Price, 127.0.0.1:8083) on the FinTekkers box, with no broker
or API key:

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

A truncated or warned price search stops the recorder, so it never saves a
partial history.

## Mocked RPCs

Both services on one port, the way the broker does. Unimplemented RPCs
return `UNIMPLEMENTED`; an unsupported filter is rejected, never ignored.
The semantics are those documented in `sigma-moves` (same code):

- **`fintekkers.services.security_service.Security/Search`**: ANDed filters
  (`IDENTIFIER EQUALS`, `SECURITY_ID EQUALS`, string `EQUALS` on
  `ASSET_CLASS` / `SECURITY_ISSUER_NAME`), `uuIds`, latest version as of
  `as_of`, empty request → `INVALID_ARGUMENT`.
- **`fintekkers.services.price_service.Price/Search`**: `SECURITY_ID` and
  `AS_OF` filters, inclusive `as_of` / `date_range` / `horizon` bounds,
  newest first, default `limit` 1,000 with the "Results limited to 1000
  records" warning, clamp at 10,000, `truncated` + `row_cap`, `TRADE_REPORT`
  excluded unless asked for, frequency buckets `UNIMPLEMENTED`.
- Both reject a `LocalTimestampProto` with no `time_zone`
  (`INVALID_ARGUMENT`), as the live services do.

## Verification (3 Dec 2026)

- **`npm test`:** 51 tests pass, with the guard loaded. (jsdom logs
  "HTMLCanvasElement.prototype.getContext not implemented" when the
  component tests mount Plotly; it does the same in ui-service.)
- **`npm run test:offline`:** 51 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed. Headless Chromium rendered both Plotly panels with the IBM Plex
  fonts and made **0 non-loopback requests and 0 failed requests**.
- **Figures** compared with https://www.fintekkers.org/free/tech-vs-sp500
  fetched at the same time (same data date, 2 Dec 2026):

| Figure | Live | Mock |
| --- | --- | --- |
| Headline | −15.1% from its 52-week high on Dec 2, 2026: worst since Nov 30, 2026 | same |
| Episodes deeper than 10% | Apr 4, 2001 −50.6%; Sep 7, 2004 −15.4%; Feb 25, 2008 −12.1%; Jul 23, 2013 −14.5%; Nov 3, 2022 −14.3%; Apr 4, 2025 −15.1%; Nov 20, 2026 −17.4% | same |
| Panel ranges | Dec 21, 1999 → Dec 2, 2026; Jan 2, 2004 → Dec 2, 2026 | same |

The whole serialised load payload (6,778 `[date, dd]` points, troughs,
latest and worst-since) was identical to the live page's.
