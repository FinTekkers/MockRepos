# FinTekkers MockRepos

Each folder here is a **standalone, offline copy of one free page** on
https://www.fintekkers.org/free. Each one contains:

- the raw data, recorded from the live services;
- a mock gRPC backend, in memory, with no Postgres;
- the page's main content (no nav or footer), running the page's own server
  load and pure functions, so the numbers match the live page.

Nothing is shared between folders. Each has its own `package.json`,
lockfile, README and scripts, and can be copied out on its own.

## Projects

| Folder | Live page | Mocked RPCs |
| --- | --- | --- |
| [`sigma-moves/`](sigma-moves/) | [/free/sigma-moves](https://www.fintekkers.org/free/sigma-moves) (σ moves + chop panel) | Security.Search, Price.Search |
| [`soma/`](soma/) | [/free/soma](https://www.fintekkers.org/free/soma) (SOMA Treasury holdings) | Position.Search |
| [`tips/`](tips/) | [/free/tips](https://www.fintekkers.org/free/tips) (TIPS, CPI-U, projected cashflows, calculator) | Security.Search, Price.Search, Valuation.RunValuation (replay) |
| [`tech-vs-sp500/`](tech-vs-sp500/) | [/free/tech-vs-sp500](https://www.fintekkers.org/free/tech-vs-sp500) (tech's drawdown vs the S&P 500) | Security.Search, Price.Search |
| [`corporate-bond/`](corporate-bond/) | [/free/corporate-bond/crwv-2030](https://www.fintekkers.org/free/corporate-bond/crwv-2030) (CoreWeave 9.25% 2030: calculator, cash flows, price/yield sweep) | Security.Search, Valuation.RunValuation (replay) |
| [`etf/`](etf/) | [/free/etf/spy](https://www.fintekkers.org/free/etf/spy), [/free/etf/tqqq](https://www.fintekkers.org/free/etf/tqqq) (shares outstanding, flows vs market move, fee revenue) | Security.Search, SecurityMetric.Search, SecurityMetric.GetLatest |
| [`request/`](request/) | [/free/request](https://www.fintekkers.org/free/request) (request-a-free-analysis form; mails to a local `outbox/`) | none (no gRPC; Gmail SMTP replaced by an outbox mock) |
| [`fx-forwards/`](fx-forwards/) | none (starter) | FX spot closes, SOFR, cross rates, CIP forward points, value dates on two holiday calendars, small UI; ports 5180 / 50058. Mocks Security.Search, Price.Search |
| [`position-recon/`](position-recon/) | none (starter) | Trader book vs custodian view of the SOMA portfolio with seeded breaks; matching, tolerances, break table; ports 5183 / 50060. Mocks Position.Search (two portfolios) |
| [`risk-limits/`](risk-limits/) | none (starter) | DV01 / duration / concentration limits on the 40 largest SOMA positions, warn and breach, pre-trade safeguard with an alert log; ports 5182 / 50059. Mocks Position.Search, Security.Search, Price.Search, Valuation.RunValuation (replay) |
| [`var-calculator/`](var-calculator/) | none (starter) | Historical and parametric VaR / expected shortfall for SPY, XLK, TQQQ, BTCUSD holdings, 10-day scaling, exceptions backtest; ports 5188 / 50065. Mocks Security.Search, Price.Search |
| [`correlation-matrix/`](correlation-matrix/) | none (starter) | Correlation heatmap and rolling 60-day correlation for SPY, XLK, TQQQ, BTCUSD, AAPL, NVDA; ports 5189 / 50066. Mocks Security.Search, Price.Search |
| [`tips-breakeven/`](tips-breakeven/) | none (starter) | Breakeven inflation by TIPS maturity (25 Nov 2026): TIPS real yields vs interpolated nominal yields; ports 5186 / 50063. Mocks Security.Search, Price.Search |
| [`cpi-calculator/`](cpi-calculator/) | none (starter) | CPI-U inflation calculator (1913-2026), cumulative/annualised inflation, year-over-year chart; ports 5187 / 50064. Mocks Security.Search, Price.Search |
| [`tax-lots/`](tax-lots/) | none (starter) | REST API: FIFO/LIFO/HIFO/specific-lot/average-cost relief, short vs long-term gains, open lots, wash-sale flag (synthetic trades); port 5190. No gRPC |
| [`portfolio-performance/`](portfolio-performance/) | none (starter) | Time-weighted (daily linked) and money-weighted (XIRR) returns, MTD/QTD/YTD vs SPY, synthetic portfolio on recorded closes; ports 5191 / 50068. Mocks Security.Search, Price.Search |
| [`yield-curve/`](yield-curve/) | none (starter) | Treasury curve from FedInvest prices (25 Nov vs 18 Nov 2026): yields, bootstrapped zero, par and 1y-forward curves, week change in bp; ports 5184 / 50061. Mocks Security.Search, Price.Search |
| [`sofr-compounding/`](sofr-compounding/) | none (starter) | SOFR compounded in arrears (plain, lookback, observation shift), 30/90/180-day averages, SOFR Index; ports 5185 / 50062. Mocks Security.Search, Price.Search |
| [`order-book/`](order-book/) | none (starter) | Price-time priority limit order book: limit/market orders, partial fills, cancel/replace, depth ladder and trade tape on a synthetic stream; port 5192. No gRPC |
| [`fix-parser/`](fix-parser/) | none (starter) | REST API: FIX 4.4 parse/validate (BodyLength, CheckSum, required tags for D/8/F) and ExecutionReport fill to TransactionProto; port 5193. No gRPC |
| [`options-pricer/`](options-pricer/) | none (starter) | Black-Scholes-Merton call/put with greeks, implied-vol solver, put-call parity and strategy payoff charts (SPY spot, SOFR defaults); port 5194. No gRPC |
| [`realized-vol/`](realized-vol/) | none (starter) | Rolling 20/60/120-day realized vol, EWMA (0.94) and vol cone for SPY, XLK, TQQQ, BTCUSD; ports 5195 / 50072. Mocks Security.Search, Price.Search |
| [`repo-calculator/`](repo-calculator/) | none (starter) | REST API: repo/reverse repo quotes (haircut or margin ratio, ACT/360, open repo re-rating, manufactured coupons) and mark-to-market margin calls; port 5198. No gRPC |
| [`collateral-margin/`](collateral-margin/) | none (starter) | Treasury collateral pools with maturity-bucket haircuts vs counterparty exposure: threshold, minimum transfer, rounding, calls and returns across two dates; ports 5199 / 50076. Mocks Security.Search, Price.Search |
| [`cash-ladder/`](cash-ladder/) | none (starter) | SOMA coupon and principal cash flows projected monthly for 10 years (TIPS at current indexed principal, FRN interest excluded); ports 5196 / 50073. Mocks Position.Search, Security.Search |
| [`qt-runoff/`](qt-runoff/) | none (starter) | SOMA Treasury runoff vs editable monthly caps with reinvestment split into bills and coupons, 24-month holdings path; ports 5197 / 50074. Mocks Position.Search, Security.Search |
| [`price-validation/`](price-validation/) | none (starter) | Price data-quality checks (stale, missing days, zero, spikes, bid/ask, duplicates, whole-source outage) on recorded Treasury, SPY, BTC and FX series, incl. a synthetic replay of the 27 Nov 2026 FedInvest outage; ports 5202 / 50079. Mocks Security.Search, Price.Search |
| [`market-data-normalizer/`](market-data-normalizer/) | none (starter) | REST API: three synthetic vendor quote formats (CSV bid/ask, JSON last/close, fixed-width 32nds) normalised to PriceProto with identifier mapping, UTC times and stale flags; port 5203. No gRPC |
| [`trade-blotter/`](trade-blotter/) | none (starter) | Trade entry with validation and T+1/T+2 settle defaults, booked into an in-memory mock ledger; blotter and derived positions; ports 5200 / 50077. Mocks Transaction.CreateOrUpdate/Search, Position.Search, Security.Search, Price.Search, Portfolio.Search |
| [`settlement-tracker/`](settlement-tracker/) | none (starter) | Synthetic trade settlement statuses on a US business-day calendar, fails ageing buckets and illustrative penalty estimates; port 5201. No gRPC |
| [`etf-lookthrough/`](etf-lookthrough/) | none (starter) | Look-through exposure of an account holding SPY plus AAPL, MSFT, NVDA via SSGA SPY holdings (25 Nov and 4 Dec 2026): per-name exposure, sectors (illustrative), top-10, overlap, SPY weight changes; ports 5206 / 50083. Mocks Security.Search, Price.Search |
| [`corporate-actions/`](corporate-actions/) | none (starter) | Synthetic dividends, splits, reverse split, special dividend and spin-off: adjustment factors, adjusted prices, total-return index and a holding's entitlements; port 5207. No gRPC |
| [`portfolio-optimizer/`](portfolio-optimizer/) | none (starter) | Long-only mean-variance: minimum-variance, max-Sharpe (SOFR risk-free) and efficient frontier for SPY, XLK, TQQQ, BTCUSD, AAPL, NVDA with weight caps; ports 5204 / 50081. Mocks Security.Search, Price.Search |
| [`rebalancer/`](rebalancer/) | none (starter) | Drift vs target weights with absolute or relative bands, whole-share trade list, cash buffer, minimum trade, cash-flow-only mode; ports 5205 / 50082. Mocks Security.Search, Price.Search |
| [`fx-revaluation/`](fx-revaluation/) | none (starter) | Illustrative seven-currency book revalued to USD with recorded FX spot: P&L split into local, FX and cross effects by currency and position; ports 5208 / 50085. Mocks Security.Search, Price.Search |
| [`frn-coupons/`](frn-coupons/) | none (starter) | Treasury FRN coupons from 13-week bill auctions (money-market yield, lockout, daily accrual), past coupons and projected next coupon; ports 5209 / 50086. Mocks Security.Search, Price.Search |
| [`fund-nav/`](fund-nav/) | none (starter) | Illustrative fund NAV (SPY, XLK, two Treasuries, cash): accrued income and fees, forward-priced subscriptions and redemptions, swing pricing; port 5212. No gRPC |
| [`fee-calculator/`](fee-calculator/) | none (starter) | REST API: management fees (daily accrual or quarterly on average/ending AUM) and performance fees with high-water mark, hard/soft hurdle, catch-up and crystallisation; port 5213. No gRPC |
| [`credit-spread/`](credit-spread/) | none (starter) | CoreWeave 9.25% 2030 vs the Treasury curve over 62 dates: bond yield, G-spread and Z-spread (repricing-checked); ports 5210 / 50087. Mocks Security.Search, Price.Search |
| [`bond-ladder/`](bond-ladder/) | none (starter) | Treasury ladder builder (25 Nov 2026 prices): equal par or equal annual cash flow, one maturity per year, cost, annual income and ladder IRR; ports 5211 / 50088. Mocks Security.Search, Price.Search |
| [`loan-amortization/`](loan-amortization/) | none (starter: REST API, no UI) | Mortgage and private-loan schedules, payoff quotes; port 5181. No gRPC (FinTekkers has no loan model yet) |

## Running a project

```sh
cd <project>
npm install        # the only step that uses the network (public npm registry)
npm run dev        # mock gRPC server + web app on 127.0.0.1; see the project README for ports
npm test           # unit tests, offline guard loaded
npm run test:offline   # the same inside a loopback-only network namespace
```

Node 20 or later.

## The pattern

Every project has the same layout, so you can move between them easily:

```
<project>/
  README.md        sources and versions, data sizes, mocked RPCs, verification
  package.json     @fintekkers/ledger-models pinned; dev/start/test/test:offline/check/record
  .npmrc           update-notifier/fund/audit off (npm must not phone home)
  data/            the raw data: recorded ledger-models messages, JSON Lines
  shared/
    ledger.ts        the one loader for @fintekkers/ledger-models
    offline-guard.mjs  throws on any non-loopback socket, DNS lookup or fetch
  mock-services/   grpc-js server implementing only the page's RPCs over data/
    src/{store,services,server}.ts, test/
  web/             SvelteKit app: the page's route, server load, components, tests
  scripts/
    dev.mjs          starts both halves with the guard preloaded
    test-offline.sh  npm test inside a loopback-only namespace
    record.ts        how data/ was produced (not needed to run)
```

## Adding a page

To add a page, copy `sigma-moves/` and adapt it. Work through these steps
in order.

### 1. Rules every page follows

- **No network at run or test time.** `npm install` is the only step that
  may use the network.
  - Loopback (127.0.0.1) between the mock gRPC server and the web app is
    allowed. Nothing may resolve or connect to anything else: FinTekkers
    hosts, the broker, Postgres, Google Fonts, CDNs or analytics.
  - This is enforced in three ways:
    - `shared/offline-guard.mjs` is loaded by vitest (`setupFiles`) and by
      every process `npm run dev` / `start` / `mock` / `web` starts
      (`node --import`);
    - `npm run test:offline` runs the suite in a loopback-only network
      namespace;
    - the project's `offline-guard.test.ts` checks that the guard works.

    Keep all three. Report both the guard run and the namespace run in the
    project README.
- **Use the published package, not copied protos.** Use
  `@fintekkers/ledger-models` from npm:
  - pin it in `package.json`, at the same version for mock-services, web and
    the recorder;
  - load it only through `shared/ledger.ts`;
  - record the version in the README.

  Use its generated messages and grpc-js service definitions
  (`*_grpc_pb.js` exports `PriceService`, `PriceClient`, …), plus the
  wrappers where the live page uses them. Don't add a `protos/` folder.
- **The raw data is `data/`.** It holds the messages the live services
  returned, as JSON Lines: one message per line,
  `{readable summary fields…, "proto": "<base64 binary>"}`.
  - `proto` is the data. The mock decodes it with
    `<Message>.deserializeBinary`.
  - The summary fields make diffs readable. Add a test that they match
    `proto`.
  - Keep `data/` to a few MB per project and note sizes in the README.
- **Keep the page's own code.** Copy the route's `+page.svelte`,
  `+page.server.ts`, its `src/lib/server/free-*.ts` load, its
  `src/lib/free/*` pure functions and its `src/components/free/*`
  components from ui-service's `origin/main` (`git show origin/main:<path>`;
  never touch the `/opt/fintekkers` checkouts).
  - Make only the changes the mock needs:
    - remove the API key;
    - point the clients at `MOCK_GRPC_ADDR` with insecure credentials;
    - fix the import paths;
    - trim shared modules such as `charts.ts` to what the page uses.
  - Say at the top of each changed file what changed. Copy the page's unit
    tests and fixtures, and make them pass.
- **Reduced front end.** `+layout.svelte` keeps only the `ft-theme.css`
  tokens, `@fontsource/ibm-plex-sans` / `-mono` and the content column. No
  FreeNav, FreeHeader, request band, footer, analytics or Google Fonts
  `<link>`. Plotly comes from `plotly.js-dist` in `node_modules` (the
  component's dynamic import already does this).

### 2. Find what the page calls

Read the route's `+page.server.ts` and follow every server load down to the
gRPC calls. Common ones:

- `src/lib/server/closes.ts`: Security.Search + Price.Search;
- `$lib/security` (`FetchSecurity`);
- security-metric, position or valuation clients in `src/lib/server/*`.

Note every RPC, the requests it sends (filters, `limit`, `as_of`,
`date_range`) and which response fields the page reads.

### 3. Record

Write `scripts/record.ts`:

- build the page's exact requests (export the builders from the copied
  server module, as `sigma-moves` does from `closes.ts`);
- send them straight to the live services on the FinTekkers box, with no
  broker or key: ledger 127.0.0.1:8082 (securities, transactions, positions,
  portfolios), price 127.0.0.1:8083 (prices, security metrics), valuation
  127.0.0.1:8080;
- save the returned messages unchanged.

Fail on truncated or warned responses rather than saving a partial history.
Record and fetch the live page at about the same time, so the data dates
match.

### 4. Mock

In `mock-services/src/services.ts`, write each RPC as a pure function:
request message in, response messages out.

- Copy the live semantics the page relies on from the service source
  (`/opt/fintekkers/price-service-rust/src/service/grpc.rs`, ledger-service,
  valuation-service): bounds, ordering, the default `limit` and its warning,
  `truncated` / `row_cap`, and the error codes.
- Reject what you don't implement (`INVALID_ARGUMENT` / `UNIMPLEMENTED`).
  Never silently ignore a filter.
- Register only those handlers in `server.ts`; grpc-js answers
  `UNIMPLEMENTED` for the rest.
- Test the services in-process (no socket). Add one end-to-end test of the
  page's read over a loopback server on port 0.

### 5. Verify

Run, in this order:

- `npm test`
- `npm run test:offline`
- `npm run check`
- `npm run dev` inside the namespace (`sh scripts/test-offline.sh npm run dev`),
  with a headless browser logging requests: expect 0 non-loopback requests
  and both charts rendered.

Then compare the page's key figures, and ideally the whole serialised load
payload, with the live page's HTML for the same data date. Write the results
into the project README.

### Pitfalls found on sigma-moves

- **ledger-models is CommonJS.** Its `*_pb.js` export through
  `goog.object.extend`, which ESM named imports can't see. `shared/ledger.ts`
  uses `createRequire` with deep `.js` paths, which works under tsx, vitest
  and Vite SSR. Don't import the package root: `index.js` logs "Done" and
  pulls in unrelated services.
- **The package ships `.ts` sources next to `.d.ts`.** svelte-check then
  type-checks them, and fails under `verbatimModuleSyntax`. `web/tsconfig.json`
  sets `"verbatimModuleSyntax": false`.
- **Field names change between versions.** Price field 10 is `getMid()` in
  ledger-models 1.1.64 (ui-service's lockfile) and `getPrice()` in 1.1.77.
  Use the version you pin.
- **The live services reject a `LocalTimestampProto` without `time_zone`.**
  `ZonedDateTime.from(...).toProto()` sets it. The mock enforces it too.
- **Weekend dates.** Closes are stamped at 00:00 UTC on trading days only,
  so test date ranges against real trading days.
- **Unprivileged `unshare -rn` is blocked on the FinTekkers box** (AppArmor).
  `test-offline.sh` falls back to `sudo -n unshare -n` and drops back to the
  user. Elsewhere use a VM or CI runner, or rely on the guard.
- **SvelteKit vs a lighter framework.** SvelteKit (Svelte 4, Kit 2, Vite 5)
  was chosen so the route, load and components copy over almost verbatim.
  ui-service is Svelte 3 / Kit 1, and its syntax runs unchanged on Svelte 4.
  `svelte.config.js` has no adapter, because only the dev server is used.
  SvelteKit reads `svelte.config.js` from the working directory, so the `web`
  scripts `cd web` first.
- **Heavy work on the live box.** `nice` npm installs and test runs. Never
  `pkill -f`; stop processes by PID.

## Repo

- One folder per page.
- Commit each project's `package-lock.json`.
- `node_modules/` and `web/.svelte-kit/` are ignored.
