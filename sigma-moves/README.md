# sigma-moves

A standalone, offline copy of **https://www.fintekkers.org/free/sigma-moves**:
the σ-move chart for SPY and TQQQ (EWMA and 100-day methods, 1Y / 5Y / All)
and the "How choppy is the market?" panel. It has recorded data, a mock gRPC
backend and the page's main content, with no database and no network access
at run or test time.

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
| Web app (the page) | http://127.0.0.1:5173/ (`WEB_PORT` to change) |
| Mock gRPC server (Security + Price) | 127.0.0.1:50051 (`MOCK_GRPC_ADDR` to change; the web app reads the same variable) |

`?method=100d` and `?chop=1y|5y` work as on the live page.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests: the page's own (copied from ui-service), the mock services (in-process), one end-to-end read over loopback gRPC, and the offline guard. |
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
    this covers Vite, SvelteKit, the ledger-models package and every other
    dependency;
  - by the mock server itself.

  `mock-services/test/offline-guard.test.ts` checks that it blocks sockets,
  DNS and fetch, and lets loopback through.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  tries these in order:
  1. `unshare -rn sh -c 'ip link set lo up && npm test'`;
  2. if unprivileged user namespaces are blocked (as on the FinTekkers box,
     `kernel.apparmor_restrict_unprivileged_userns=1`), `sudo -n unshare -n`,
     then drops back to the calling user;
  3. otherwise it exits 2. The fallback is plain `npm test` (the guard still
     applies), or running it on a Linux VM or CI runner.

  Pass a command to run something else offline, e.g.
  `sh scripts/test-offline.sh npm run dev`.
- **Nothing phones home:**
  - `.npmrc` turns off npm's update notifier, funding and audit calls.
  - Vite and SvelteKit have no telemetry.
  - Plotly (`plotly.js-dist`) and the IBM Plex fonts (`@fontsource/*`) are
    bundled from `node_modules`. There are no CDNs, no Google Fonts and no
    analytics.
  - The servers bind to 127.0.0.1 only.

## Layout

```
data/            the raw data: recorded ledger-models messages (see Data)
shared/
  ledger.ts        the one loader for @fintekkers/ledger-models (classes, services, wrappers)
  offline-guard.mjs  blocks non-loopback network use
mock-services/   gRPC server: Security.Search + Price.Search over data/, in memory
  src/store.ts     decodes data/ at startup
  src/services.ts  the two RPCs as pure functions (request message in, response messages out)
  src/server.ts    grpc-js wiring with the package's service definitions
  test/            semantics tests (in-process), the page's read over loopback, the guard
web/             SvelteKit app: the page's main content only
  src/routes/      +page.svelte / +page.server.ts (the live route), reduced +layout.svelte
  src/lib/free/    sigma.ts, chop.ts (verbatim), charts.ts (trimmed), etf.ts/types.ts (helpers)
  src/lib/server/  free-sigma.ts, free-chop.ts (API key removed), closes.ts (mock address)
  src/components/  PlotlyChart, SigmaPanel, ChopPanel (verbatim)
  src/tests/       free-sigma / free-chop unit tests + fixtures (from ui-service)
scripts/
  dev.mjs          starts mock-services and web together, guard loaded
  test-offline.sh  npm test in a loopback-only network namespace
  record.ts        the recorder that wrote data/
```

## Sources

| Source | Version |
| --- | --- |
| `@fintekkers/ledger-models` (npm): generated messages, grpc-js service definitions, wrappers | **1.1.77**, pinned in `package.json`; mock-services, web and the recorder all load it through `shared/ledger.ts` |
| ui-service: page, loads, components, tests | `8cfd92a34cd058425070a4a57fe20e8fc7a94ca2` (origin/main, 29 Nov 2026) |

There are no `.proto` files here. The package ships the generated code, not
the protos.

### Changes from ui-service

- **`web/src/lib/server/closes.ts`:** the same ledger-models classes and
  wrappers (`QueryPriceRequestProto`, `DateRangeProto`, `ZonedDateTime`,
  `PositionFilter`, `UUID`, `stampOwn`, the decimal codec), with three
  changes:
  - the clients dial the mock server in plaintext, not the broker with an
    API key;
  - the identifier branch of `FetchSecurity` (`$lib/security`) is inlined;
  - the request builders are exported for the recorder.

  `readAllPrices` is unchanged.
- **`free-sigma.ts` / `free-chop.ts` / `+page.server.ts`:** the
  `FT_HOMEPAGE_API_KEY` parameter and the "not configured" branch were
  removed.
- **`charts.ts`:** trimmed to the shared helpers plus `sigmaSpec` and `chopSpec`.
- **Layout:** no FreeNav, FreeHeader, dataset picker, request band, footer or
  Google Fonts. It keeps the theme tokens, local fonts and the content column.

## Data

The data was recorded on 3 Dec 2026, 15:05 UTC. The latest close is 2 Dec 2026.

| File | Contents | Size |
| --- | --- | --- |
| `data/securities.jsonl` | the SPY and TQQQ `SecurityProto`s Security.Search returned | 1 KB |
| `data/prices/SPY.jsonl` | 8,519 `PriceProto`s, 1993-01-29 → 2026-12-02, oldest first | 1.7 MB |
| `data/prices/TQQQ.jsonl` | 4,228 `PriceProto`s, 2010-02-11 → 2026-12-02 | 0.8 MB |
| `data/index.json` | when and where it was recorded; per-ticker uuid, row count, first/last close | 1 KB |

That is 2.4 MB in total. `web/src/tests/fixtures` (0.66 MB) are
ui-service's own test fixtures.

Each line is one message, for example:

```json
{"asOf":"2026-12-02T00:00:00Z","price":"738.859985","proto":"CAsSAhgBKhIK…"}
```

- `proto` is the data: base64 of the message's binary encoding, exactly the
  bytes the live service returned. The mock decodes it with
  `PriceProto.deserializeBinary` / `SecurityProto.deserializeBinary`.
- The other fields are a readable summary, so diffs show what changed. A test
  checks that they agree with `proto`.
- Binary is used because google-protobuf JS has no proto3 JSON codec.

### Recording

`scripts/record.ts` sends the page's own requests (the builders in
`closes.ts`) straight to ledger-service (Security, 127.0.0.1:8082) and
price-service (Price, 127.0.0.1:8083) on the FinTekkers box. It doesn't use
the broker or an API key. To record again, run this on the box:

```sh
LEDGER_ADDR=127.0.0.1:8082 PRICE_ADDR=127.0.0.1:8083 npm run record
```

A truncated or warned price search stops the recorder, so it never saves a
partial history.

## Mocked RPCs

The mock serves both services on one port, the way the broker does.
Unimplemented RPCs return `UNIMPLEMENTED`. An unsupported filter is rejected,
never ignored.

- **`fintekkers.services.security_service.Security/Search`** (ledger-service):
  - filters are ANDed: `IDENTIFIER EQUALS` (packed `IdentifierProto`),
    `SECURITY_ID EQUALS`, and string `EQUALS` on `ASSET_CLASS` /
    `SECURITY_ISSUER_NAME`;
  - `uuIds`;
  - it returns the latest version of each security as of `as_of`;
  - a request with no filter and no UUIDs gets `INVALID_ARGUMENT`;
  - the response is one message.
- **`fintekkers.services.price_service.Price/Search`** (price-service-rust
  `src/service/grpc.rs`):
  - filters: `SECURITY_ID EQUALS / NOT_EQUALS` and `AS_OF` comparisons;
  - `uuIds` (price IDs);
  - time bounds, all inclusive: `as_of` (default now), `date_range` and
    `horizon`;
  - order is newest first;
  - `limit`: unset gives 1,000 rows with the warning "Results limited to 1000
    records"; values above 10,000 are clamped silently;
  - `truncated` + `row_cap` are set when more rows matched;
  - `TRADE_REPORT` sources are excluded unless `price_sources` asks for them;
    `price_kinds` filters;
  - a frequency bucket returns `UNIMPLEMENTED`;
  - the response is one message.
- Both services return `INVALID_ARGUMENT` for a `LocalTimestampProto` with no
  `time_zone`, as the live services do.

## Verification (3 Dec 2026)

- **`npm test`:** 65 tests pass, with the guard loaded.
- **`npm run test:offline`:** 65 tests pass. On this box it ran through the
  `sudo unshare -n` branch, because `unshare -rn` is blocked by AppArmor.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed. Headless Chromium rendered both Plotly charts with the IBM Plex
  fonts and made **0 non-localhost requests and 0 failed requests**.
- **`npm run check`:** 0 errors.
- **Figures** compared with https://www.fintekkers.org/free/sigma-moves
  fetched at the same time (same data date, 2 Dec 2026):

| Figure | Live | Mock |
| --- | --- | --- |
| SPY latest σ (EWMA) | −0.02σ on Dec 2, 2026 | same |
| SPY days outside ±3σ, 1Y (EWMA / 100d) | 5 / 6 | same |
| SPY top outliers, 1Y EWMA | Nov 5 −5.50σ, Jun 5 −3.86σ, Jan 20 −3.77σ, Mar 31 +3.04σ, Nov 23 +3.03σ | same |
| SPY top outliers, 1Y 100d | Nov 5 −5.85σ, Nov 23 +4.86σ, Nov 20 −4.05σ, Mar 31 +3.64σ, Apr 8 +3.08σ | same |
| Chop latest | 4 of 13 (week ending Dec 4, 2026) | same |
| Current streak | No current streak | same |
| 2022 peak | 10 of 13, week ending Nov 4, 2022 | same |
| Now vs 20% bear | 5.2% below the high of Oct 6, 2026 | same |

All 26,844 serialised data points in the page payload (both funds, both
methods, and every chop week) were identical to the live payload, for both
`?method=` values.
