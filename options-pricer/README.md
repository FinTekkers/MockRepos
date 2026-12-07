# options-pricer

A standalone, offline **starter project** for pricing European options: a
Black-Scholes(-Merton) call and put with a continuous dividend yield, the
five first-order greeks, an implied volatility solver, the put-call parity
check, and a payoff / P&L-at-expiry chart for a single option or a simple
strategy (straddle, vertical spreads). It is not a copy of a live
fintekkers.org page. It is a starting point that follows the same rules as
the other folders, with no database and no network access at run or test
time.

**There is no gRPC data**, so like `request/` there is no `mock-services/`,
no `scripts/record.ts` and no `@fintekkers/ledger-models` dependency. The
two market inputs it uses as defaults (a spot and a rate) were copied from
recorded FinTekkers data in other MockRepos folders (see Data). The offline
guard, `npm run test:offline` and `offline-guard.test.ts` are kept.

The logic is deliberately small: plain functions in
`web/src/lib/options/bs.ts` and `strategy.ts`, each with an **"Extend
here"** note saying what a real implementation would add.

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
| Web app (the page) | http://127.0.0.1:5194/ (`WEB_PORT` to change) |

The page shows:

- **inputs**: spot (default: SPY's last recorded close, 728.080017 on
  4 Dec 2026), strike (default: spot rounded to 5, i.e. 730), days to
  expiry (30), volatility (20%), rate (default: the 4 Dec 2026 SOFR fixing,
  3.91%, converted to 3.9641% continuous) and dividend yield (0%), with a
  reset button. Strike, expiry, volatility and dividend yield are inputs
  with **illustrative defaults**, not market data;
- **price and greeks** for the call and the put, with d1 and d2;
- **implied volatility**: type a market call and put price (they start at
  the model prices rounded to cents) and see the volatility each implies,
  the solver used and its step count;
- **put-call parity**: C − P against S·e^(−qT) − K·e^(−rT) for the model
  prices (gap ≈ 0) and for the typed market prices;
- **payoff**: long call, long put, long straddle, bull call spread or bear
  put spread, the legs priced by the model, net premium, breakevens, max
  profit and max loss, and a chart of P&L per share at expiry (solid) and
  today if only the spot moved (dashed), with strikes and spot marked.

| Script | What it does |
| --- | --- |
| `npm test` | Unit tests (pricing, greeks, implied vol, parity, strategies, chart spec), the server load, and the offline guard. |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up (see below). |
| `npm run check` | svelte-check. |
| `npm run web` | The web app on its own, with the guard loaded (same as `dev`). |

## The starter logic (`web/src/lib/options/`)

| File | What it does |
| --- | --- |
| `bs.ts` | `normCdf` / `normPdf`, `d1d2`, `price`, `greeks`, `perUnit` (display units), `priceBounds`, `impliedVol`, `parity`, `sofrToContinuous`. |
| `strategy.ts` | `STRATEGIES`, `buildStrategy`, `intrinsic`, `netPremium`, `pnlAtExpiry`, `pnlToday`, `summarize` (breakevens, max profit / loss), `spotGrid`. |
| `charts.ts` | The payoff chart's Plotly spec, as plain data. |
| `format.ts` | Display helpers. |

**Method and simplifications:**

- **Model.** Black-Scholes-Merton for European exercise on an asset with a
  continuous dividend yield q, flat r and σ, continuous compounding:
  d1 = [ln(S/K) + (r − q + σ²/2)T] / (σ√T), d2 = d1 − σ√T,
  call = S·e^(−qT)·N(d1) − K·e^(−rT)·N(d2),
  put = K·e^(−rT)·N(−d2) − S·e^(−qT)·N(−d1).
- **N(x).** Marsaglia's Taylor series (2004): absolute error about 1e-15
  (so the far tails are only good to ~1e-16 absolute); 0 or 1 beyond
  |x| = 37.
- **Greeks.** Closed forms. `greeks` returns raw units (vega and rho per
  1.00 of σ / r, theta per year); the page shows vega per vol point, rho per
  1% and theta per calendar day (/365). Theta is −∂V/∂T.
- **Time.** T = calendar days / 365. No trading-day clock or expiry time.
- **Rate.** SOFR is an overnight ACT/360 simple rate; the default is
  converted with r = 365·ln(1 + s/360) (3.91% → 3.96409%) and then used as
  a flat rate to expiry. A real pricer would discount on a SOFR OIS curve.
- **Dividend yield.** Defaults to 0%: FinTekkers has no dividend data here,
  and SPY's recorded closes look dividend-adjusted (see var-calculator's
  README). Type a yield to use one.
- **Implied volatility.** Newton-Raphson on vega from the
  Manaster-Koehler start σ₀ = √(2|ln(F/K)|/T) (floored at 10%), keeping a
  bracket [1e-6, 5] that always holds the root. A Newton step that leaves
  the bracket, or a vega below 1e-12, switches to bisection. Stops when
  |model − target| < 1e-10. A price on or outside the no-arbitrage bounds
  (e.g. equal to intrinsic, where σ is not identified) is rejected with a
  message rather than solved.
- **Strategies.** Per share (one listed contract is usually 100 shares).
  Premiums are the model prices at the inputs; P&L at expiry ignores the
  financing of the premium. The expiry P&L is piecewise linear with kinks at
  the strikes, so breakevens and extremes are found exactly from the values
  at 0, at each strike and the slope above the top strike (unbounded profit
  or loss is reported as "unlimited").
- **Not included:** American exercise, discrete dividends, a rate curve, a
  volatility smile or surface, second-order greeks, more strategies
  (strangle, butterfly, condor, collar, calendars). These are listed under
  "Extend here" in `bs.ts` and `strategy.ts`.

## Offline: enforced, not just documented

The setup is the same as in `request/` and `var-calculator/`.

- **Guard:** `shared/offline-guard.mjs` (copied unchanged) patches
  `net.Socket#connect`, `dns.lookup`, `dns.promises.lookup`, every
  `dns.resolve*` and `fetch`. Anything other than 127.0.0.0/8, ::1 or
  localhost throws `OfflineViolation`. It is loaded by vitest
  (`setupFiles`) and by the Vite process `npm run dev` starts
  (`NODE_OPTIONS=--import`). `tests/offline-guard.test.ts` checks it.
- **Network namespace:** `npm run test:offline` (`scripts/test-offline.sh`)
  runs the suite in a loopback-only namespace: `unshare -rn`, else
  `sudo -n unshare -n` (as on the FinTekkers box, where unprivileged user
  namespaces are blocked).
- **Nothing phones home:** `.npmrc` turns off npm's update notifier,
  funding and audit calls; IBM Plex comes from `@fontsource/*` and Plotly
  from `plotly.js-dist`, both in `node_modules`; there are no CDNs,
  analytics or Google Fonts; Vite binds to 127.0.0.1 only.

## Layout

```
data/market-defaults.json   the default spot and rate, copied lines (see Data)
shared/offline-guard.mjs    blocks non-loopback network use (copied from request/)
web/                        SvelteKit app
  src/routes/               +page.svelte (the UI), +page.server.ts, reduced +layout.svelte
  src/lib/options/          the starter logic (pure functions, see above)
  src/lib/server/defaults.ts  the server load: reads data/market-defaults.json
  src/components/           PlotlyChart.svelte (from var-calculator)
  src/tests/                bs, strategy and page-load tests
tests/offline-guard.test.ts
scripts/
  dev.mjs          starts the web app, guard loaded (from request/)
  test-offline.sh  npm test in a loopback-only network namespace
  check_figures.py the independent Python check of the figures
```

## Sources and versions

| Source | Version |
| --- | --- |
| `request/` (this repo): no-gRPC layout, `shared/`, `scripts/dev.mjs`, `test-offline.sh`, `.npmrc`, vitest config, `+layout.svelte`, `ft-theme.css`, offline-guard test | as in the repo on 7 Dec 2026 |
| `var-calculator/`: `PlotlyChart.svelte`, card / table / toggle styling, chart tokens | as in the repo on 7 Dec 2026 |
| Hull, *Options, Futures, and Other Derivatives*: worked examples used as test oracles | Examples 15.6, 17.1 and 19.1 (numbering as in the 8th edition) |

Changes from the copies: `dev.mjs` drops the outbox and uses port 5194;
`vite.config.ts` uses port 5194; `PlotlyChart.svelte` imports `PlotSpec`
from `$lib/options/charts`; `app.html` adds an empty `data:` favicon so the
browser does not request `/favicon.ico` (a 404 console error otherwise).

## Data

`data/market-defaults.json` (1.3 KB) holds two lines copied **verbatim**
(readable fields and the recorded base64 `proto`) on 7 Dec 2026:

| Default | Value | Copied from | Originally recorded |
| --- | --- | --- | --- |
| Spot | SPY close **728.080017**, 4 Dec 2026 | `var-calculator/data/prices/SPY.jsonl`, last line | FinTekkers price-service, 7 Dec 2026 19:57 UTC |
| Rate | SOFR fixing **3.91%**, 4 Dec 2026 | `fx-forwards/data/prices/SOFR.jsonl`, last line | FinTekkers price-service, 7 Dec 2026 19:39 UTC |

The file also records each security's uuid and the source. Only these two
numbers are market data. Every other default on the page is an
illustrative input, and the file's `note` says so.

## Verification (7 Dec 2026)

- **`npm test`:** 4 files, **43 tests pass**, with the guard loaded:
  bs 21, strategy 13, page-load 4, offline guard 5.
- **`npm run test:offline`:** 43 tests pass, through the `sudo unshare -n`
  branch.
- **`npm run check`:** 0 errors, 0 warnings.
- **`npm run dev` in a loopback-only namespace:** curl to fintekkers.org
  failed, as expected; headless Chromium loaded the page with **0
  non-loopback requests, 0 failed requests and 0 console errors**, and the
  payoff chart rendered. The defaults showed call 16.8754 / put 16.4208,
  call delta 0.5158, gamma 0.00955, vega 0.8321 per point, theta −0.3163
  per day, rho 0.2948 per 1%; implied vols from the cent-rounded prices of
  20.006% and 19.999% (Newton, 3 steps); the straddle's breakevens 696.70
  and 763.30; and the 730/765 bull call spread a net debit of 11.7939,
  breakeven 741.79, max profit 23.2061.
- **Textbook checks** (in `bs.test.ts`, to Hull's printed precision):

  | Hull example | Inputs | Hull | This pricer |
  | --- | --- | --- | --- |
  | 15.6 | S 42, K 40, r 10%, σ 20%, T 0.5 | d1 0.7693, d2 0.6278, call 4.76, put 0.81 | 0.769263, 0.627841, 4.759422, 0.808599 |
  | 17.1 (dividend yield) | S 930, K 900, r 8%, q 3%, σ 20%, T 2/12 | call 51.83 | 51.832957 |
  | 19.1 (greeks) | S 49, K 50, r 5%, σ 20%, T 20/52 | call 2.40, Δ 0.522, Γ 0.066, vega 12.1, Θ −4.31/yr, ρ 8.91 | 2.400527, 0.521605, 0.065544, 12.105480, −4.305330, 8.906962 |

- **Independent check:** `python3 scripts/check_figures.py` is plain
  Python (N from `math.erfc`, the closed forms written out separately,
  implied vol by plain bisection). The tests match it to 1e-9 or better for
  the Hull cases, the dividend-yield put greeks, the page defaults, the
  straddle breakevens and the implied vol of a 15.00 call at the defaults
  (17.746235%).
- **Other tests:** greeks against central finite differences of the price,
  put-call relations (Δc − Δp = e^(−qT), equal gamma and vega), parity gaps
  of ~0 for model prices, monotonicity in σ within the no-arbitrage bounds,
  implied-vol round trips across strikes and vols for calls and puts, both
  bisection fallbacks, rejection of out-of-bounds prices, and strategy
  breakevens / extremes worked by hand.
