# order-book

A **starter project**: a limit order book matching engine with price-time
priority, and a small SvelteKit page showing it. It is a starting point,
not a finished exchange. The logic is plain TypeScript, tested, and marked
**"Extend here"** where it stops.

The engine handles:

- limit and market orders;
- partial fills;
- cancel and cancel/replace;
- trade prints;
- best bid/offer and depth.

**All data is synthetic.** The ticker `DEMO` is made up, and so is every
order in it. A seeded pseudo-random generator produces the order stream
(`data/synthetic-orders.json`, labelled `"synthetic": true`). The page
shows this label above the quote. None of it is market data.

Unlike the copied pages, this is not a fintekkers.org page, and it has **no
gRPC backend**:

- FinTekkers has no order or execution service to mock.
- The engine runs inside the SvelteKit server process.
- `@fintekkers/ledger-models` is not used: the engine has no protos.
  `fix-parser/` shows how a fill becomes a `TransactionProto`.

The project keeps the MockRepos conventions, copied from `request/` (the
other no-gRPC SvelteKit project):

- `.npmrc`;
- the offline guard;
- `scripts/dev.mjs` and `scripts/test-offline.sh`;
- the `dev`/`start`/`test`/`test:offline`/`check` scripts;
- the reduced layout with local IBM Plex fonts and `ft-theme.css`.

## Run it

You need Node 20 or later (tested on 22). **`npm install` is the only step
that may use the network.**

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| Web page | http://127.0.0.1:5192 (`WEB_PORT` changes the port; it binds 127.0.0.1 only) |
| Synthetic stream | `data/synthetic-orders.json` (38.6 KB, 400 commands) |

| Script | What it does |
| --- | --- |
| `npm test` | The engine, invariant, cross-check, stream, price, page-action and offline-guard tests, with the guard loaded |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up |
| `npm run check` | `svelte-kit sync` + `svelte-check` (TypeScript and Svelte) |
| `npm run stream` | Rewrites `data/synthetic-orders.json` from the generator. You don't need it to run the page. |

## The page

The page has one in-memory book, built from the first 300 synthetic
commands. It shows:

- **Quote line:** the best bid and offer with their sizes, the spread and
  the mid.
- **Depth ladder:** up to 10 levels a side. Asks are above the spread row,
  bids below. Each level shows its total size, as a bar, and its number of
  orders.
- **Order entry:** buy or sell; limit (price in dollars, at most 2 decimals)
  or market; a quantity. Your orders get the ids U1, U2, … and owner `you`.
  A one-line result shows after each order, e.g.
  `U1: Filled 100 @ 100.19.`
- **Your orders:** each with its filled and open quantity and its status,
  and a Cancel button while it is open. You can cancel only your own orders.
- **Trade tape:** the latest 25 prints, newest first, with the aggressor
  side and the buy and sell order ids.
- **Replay next 25 synthetic orders** feeds in more of the stream (400
  commands in all). **Reset** goes back to command 300.

The forms post to SvelteKit actions and work without JavaScript. The book
lives in the server process, so a restart starts over. Every visitor shares
the same book.

## Layout

```
data/synthetic-orders.json   the SYNTHETIC stream (header + one command per line)
shared/offline-guard.mjs     blocks non-loopback network use
web/src/lib/engine/          the core: plain TypeScript, no Svelte
  types.ts                   orders, commands, events, trades, depth, BBO
  engine.ts                  MatchingEngine + replay()
  price.ts                   ticks <-> dollar strings
  stream.ts                  seeded synthetic stream generator (mulberry32)
web/src/lib/server/
  demo.ts                    the page's single in-memory book
  describe.ts                one-line event summaries for the page
web/src/routes/              +page.svelte, +page.server.ts (load + actions), +layout.svelte
web/src/tests/               vitest (see Tests)
scripts/
  dev.mjs                    vite dev with the guard preloaded
  test-offline.sh            npm test in a loopback-only namespace
  write-stream.ts            npm run stream
```

## The engine (`web/src/lib/engine/engine.ts`)

- **Units.** Prices are integer ticks: one tick is $0.01, so 10005 is
  $100.05. Quantities are integer shares. Matching never uses a float.
- **Commands.** These are `new` (an order), `cancel` (an id) and `replace`
  (an id, an optional new price, and a new open quantity). `apply(cmd)`
  returns the command's events in order: `accepted`, `rejected`, `trade`,
  `rested`, `cancelled` and `replaced`. Each command gets the next sequence
  number, and there is no clock.
- **Price-time priority.** Bids are matched highest first and asks lowest
  first. At one price, orders fill in the order they arrived (FIFO). A
  partly filled resting order keeps its place.
- **Limit orders** trade while the opposite best price crosses their limit;
  touching it is enough. The rest of the order rests on the book.
- **Market orders** trade with whatever is on the book, across levels. Any
  remainder is cancelled (reason `market-unfilled`), never rested.
- **Trade prints** are at the resting (maker) order's price, so an
  aggressive limit gets price improvement. Each print has
  `tradeId, seq, price, qty, buyOrderId, sellOrderId, makerOrderId,
  takerOrderId, aggressor`.
- **Cancel** removes the open quantity and drops a level once it is empty.
  Cancelling an unknown, filled or cancelled order is rejected.
- **Replace** sets the new open (leaves) quantity, and optionally a price:
  - the same price and the same or a smaller size **keeps** time priority;
  - a new price or a larger size **loses** it. The order re-enters as an
    aggressor at the back of its level, and trades at once if the new price
    crosses.
- **Validation.** These are rejected: a missing id or a duplicate id (ids
  are never reused); a side other than buy/sell; a type other than
  limit/market; a quantity that is not a positive integer; a limit order
  without a positive integer price; a market order with a price.
- **Book and order state.**
  - `bbo()` returns the bid, ask, spread and mid in ticks.
  - `depth(n)` returns the aggregated levels.
  - `trades()`, `order(id)`, `openOrders(side)` and `snapshot()` (the full
    queue order) are also available.
  - Each order tracks `offered`, `filled`, `open` and `cancelled`, with
    `offered = filled + open + cancelled`. `offered` grows by the new
    quantity when a replace re-enters the order.

### Simplifications (Extend here)

These are marked in the source:

- **Not implemented:**
  - self-trade prevention (owner is carried but not checked);
  - time in force (IOC/FOK/GTD);
  - stop orders;
  - iceberg orders;
  - price bands and market-order protection;
  - tick and lot tables;
  - more than one instrument.
- **Book structure:** sorted arrays and `splice` are fine at demo sizes. Use
  a tree or a heap before using this for volume.
- **The page:** it has one shared book and no persistence, and it reloads
  the data after each action. Swap in a websocket feed to push updates
  (`web/src/lib/server/demo.ts`).

## The synthetic stream (`web/src/lib/engine/stream.ts`)

`generateStream({ seed, count })` uses mulberry32, a small published 32-bit
PRNG. The default stream is seed 20261207, 400 commands. How it builds them:

- **Fair value:** a random walk that starts at $100.00 and moves one tick
  with probability 0.3 per command.
- **Limit orders (70%):** buys below fair value and sells above it, 0–9
  ticks away, mostly near the touch. 12% are priced 0–3 ticks through fair
  value, so they trade.
- **Market orders (8%):** 100–500 shares.
- **Cancels (15%) and replaces (7%):** each picks an open synthetic order.
  Half the replaces cut the size and half move the price 1–2 ticks.
- **Sizes:** round lots of 100 × 1–10.

The generator runs its own engine, so its cancels and replaces always pick
orders that are open at that point. The default stream has no rejects.

| Default stream (`data/synthetic-orders.json`) | Value |
| --- | --- |
| Commands | 400: 279 limit, 37 market, 53 cancel, 31 replace |
| After 300 commands (the page's start) | 143 trades, 42,800 shares; BBO 400 × 100.16 / 100.19 × 1,000 |
| After all 400 | 186 trades, 54,700 shares; BBO 4,100 × 100.09 / 100.10 × 500 |
| Trade price range | 100.00–100.24 |

## Tests (7 Dec 2026)

| Run | Result |
| --- | --- |
| `npm test` (guard loaded) | 6 files, 61 tests passed |
| `npm run test:offline` (`sudo -n unshare -n`, loopback only) | 6 files, 61 tests passed |
| `npm run check` | svelte-check: 0 errors, 0 warnings |

The tests cover:

- **`engine.test.ts`: hand-worked books.**
  - The worked example: asks 100.10 × 300 (A1), 100.10 × 200 (A2) and
    100.12 × 500 (A3). A buy of 600 at 100.11 fills 300 @ 100.10 from A1,
    then 200 @ 100.10 from A2, and rests 100 @ 100.11.
  - Price before time, FIFO at a level, and a partly filled maker keeping
    its place.
  - Touching vs one tick short, and prints at the maker's price.
  - A market sweep, checked against a VWAP worked by hand:
    (500 × 100.10 + 200 × 100.12) / 700 = 100.10571.
  - A market remainder cancelled, and a market order into an empty side.
  - Cancel and its rejects.
  - Replace: a smaller size keeps priority; a larger size or a new price
    loses it; a crossing replace trades; replace rejects.
  - Every validation reject, duplicate ids, and the event sequence numbers.
- **`invariants.test.ts`.**
  - After **every command** of 25 seeded streams of 300 commands, these
    hold:
    - the book is never crossed or locked;
    - the levels are sorted, with no empty level;
    - `offered = filled + open + cancelled` for every order;
    - the book's total equals the sum of the orders' open quantities;
    - buy fills = sell fills = traded quantity;
    - market orders never rest.
  - A deliberately corrupted order is caught, so the checks are not
    vacuous.
  - No buyer pays above, and no seller receives below, their limit.
- **Independent cross-check (`reference.ts`).** A naive second matcher (a
  flat list, scanned for the best price and then the earliest arrival on
  every fill) is given 10 seeds × 500 commands. It produces the **same
  trades and the same final book**, queue order included.
- **`stream.test.ts`: determinism.**
  - The same commands give identical events, trades and book.
  - The same seed gives the same stream, and a different seed a different
    one.
  - A shorter stream is a prefix of a longer one with the same seed.
  - The data file equals the generator output, is labelled synthetic, and
    replays with no rejects.
- **`price.test.ts`:** ticks to dollars and back.
- **`page-actions.test.ts`:**
  - the load equals a fresh replay of the first 300 commands;
  - lifting the offer, resting, and a market sell past the bids;
  - form validation (400s that leave the book alone);
  - cancel (own orders only), step and reset.
- **`offline-guard.test.ts`:** the guard.

**`npm run dev` in a loopback-only namespace.** It was run as
`sh scripts/test-offline.sh sh <script>` with headless Chromium:

- curl to fintekkers.org failed, as expected;
- the page loaded with **0 non-loopback requests, 0 failed requests and 0
  console errors**;
- the quote showed `400 × 100.16 / 100.19 × 1,000`, and the
  ladder had 20 rows (9 ask levels, the spread row and 10 bid levels);
- buying 100 at 100.19 through the form printed `U1: Filled 100 @ 100.19.`,
  and trade #144 (`U1 / S233`) appeared at the top of the tape;
- "Replay next 25" moved the stream to 325 of 400.
