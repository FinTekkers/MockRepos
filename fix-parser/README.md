# fix-parser

A **starter project**: a FIX 4.4 tag=value parser and validator behind a
small REST API, plus a converter that turns an ExecutionReport fill into a
FinTekkers `TransactionProto` from `@fintekkers/ledger-models`. It is a
starting point, not a FIX engine. The logic is small, tested and marked
**"Extend here"** where it stops.

What it does:

- reads messages with either delimiter: **SOH** (`\x01`, as on the wire)
  or **`|`** (the readable form used in logs);
- verifies **BodyLength(9)** and **CheckSum(10)**;
- checks the required tags of **NewOrderSingle (D)**, **ExecutionReport
  (8)** and **OrderCancelRequest (F)**, plus the conditional ones, field
  formats and the main enumerations;
- **converts a fill** (ExecutionReport with ExecType F) into a
  `TransactionProto`. It lists every FIX tag it did not use and every proto
  field it left unset, each with the reason. Nothing is guessed.

**The sample messages are synthetic** (`data/samples.json`, labelled
`"synthetic": true`):

- the parties (`SYNTH-BROKER`, `FT-DEMO`), ids, symbols (`DEMO`, `SYNTH0001`)
  and prices are made up;
- every message carries `Text(58)="SYNTHETIC SAMPLE - not a real order"`;
- none is a real order, fill or market price.

Like `loan-amortization/`, this has **no gRPC backend and no UI**. No
FinTekkers service speaks FIX, so there is nothing to record or mock. It
keeps the shared MockRepos conventions:

- `.npmrc`;
- the offline guard;
- `scripts/dev.mjs` and `scripts/test-offline.sh`;
- the `dev`/`start`/`test`/`test:offline`/`check` scripts.

## Run it

You need Node 20 or later (tested on 22). **`npm install` is the only step
that may use the network.**

```sh
npm install
npm run dev        # or: npm start
```

| What | Where |
| --- | --- |
| REST API | http://127.0.0.1:5193 (`PORT` changes the port; it binds 127.0.0.1 only) |
| OpenAPI 3.1 | http://127.0.0.1:5193/openapi.json |
| Sample messages | `data/samples.json` (5.8 KB, 11 messages; `SAMPLES_FILE` changes the path) |

| Script | What it does |
| --- | --- |
| `npm test` | Parser, validator, converter, samples and API tests (the API over loopback), with the offline guard loaded |
| `npm run test:offline` | `npm test` inside a network namespace with only loopback up |
| `npm run check` | `tsc --noEmit` over `src/`, `shared/`, `scripts/` and `tests/` |
| `npm run samples` | Rewrites `data/samples.json` (see `scripts/write-samples.ts`). You don't need it to run. |

## Offline

This works the same way as in `sigma-moves/` and `loan-amortization/`:

- `shared/offline-guard.mjs` is loaded by vitest (`setupFiles`) and by the
  server that `npm run dev` starts (`NODE_OPTIONS=--import`);
- `tests/offline-guard.test.ts` checks the guard;
- `npm run test:offline` runs the tests in a loopback-only namespace
  (`unshare -rn`, or `sudo -n unshare -n` on the FinTekkers box).

## Layout

```
data/samples.json      11 SYNTHETIC sample messages, each with what it should validate/convert to
shared/
  ledger.ts            the one loader for @fintekkers/ledger-models (protos + decimal codec)
  offline-guard.mjs    blocks non-loopback network use
src/fix/               the core: plain functions
  dictionary.ts        FIX 4.4 tags, types, enums, required tags per MsgType
  parse.ts             parseFix, BodyLength / CheckSum, buildFix
  validate.ts          validate -> { valid, errors, warnings }
  to-transaction.ts    executionReportToTransaction, summarize
src/
  samples.ts           loads data/samples.json
  api.ts               the REST routes on node:http
  openapi.ts           GET /openapi.json
  server.ts            listens on 127.0.0.1:5193
tests/                 vitest: parse, validate, to-transaction, samples, api, offline-guard
scripts/
  dev.mjs              runs src/server.ts under tsx with the guard preloaded
  test-offline.sh      npm test in a loopback-only network namespace
  write-samples.ts     npm run samples
```

The dependency is `@fintekkers/ledger-models` **1.1.77**, pinned at the
same version as the other folders. It brings `google-protobuf` and
`decimal.js` with it. The dev dependencies are tsx, TypeScript, vitest and
`@types/node`. There is no web framework: the API runs on `node:http`.

## The starter logic

### Parsing (`src/fix/parse.ts`)

- **Delimiter.** The parser uses SOH if the text contains one, otherwise
  `|`. With `|`, a value can't contain a `|` (Extend here).
- **Fields.** The text is split into `{tag, value, name}`, in order. Only
  the first `=` splits a field, so a value can contain `=`. Tags must be
  positive integers with no leading zero. A final newline is tolerated.
  `trailingDelimiter` records whether the message ended with a delimiter,
  as FIX requires.
- **BodyLength** is the number of bytes after the delimiter that ends the
  `9=` field, up to and including the delimiter before `10=`.
- **CheckSum** is the sum of every byte before `10=`, delimiters included,
  mod 256, as three digits.
- **Both are computed as if the delimiter were SOH.** A `|` rendering of a
  real message still carries the SOH checksum. The lengths are the same,
  because both delimiters are one byte. Bytes are UTF-8.
- **Errors.** A `FixParseError` (HTTP 400) is thrown only when the text
  can't be read as tag=value fields: it is empty, has no delimiter, has a
  field without `=`, or has a non-numeric tag. The validator judges
  everything else.
- **`buildFix(body)`** adds `8`/`9`, computes BodyLength and appends
  CheckSum. The samples and tests use it.

### Validation (`src/fix/validate.ts`)

Validation returns every problem, not just the first, as
`{code, tag?, message}`. A message is `valid` when it has no errors;
warnings don't count.

- **Framing:**
  - `8`, `9` and `35` must be the first three fields and `10` the last;
  - the message must end with a delimiter;
  - BeginString must be `FIX.4.4`.
- **Integrity:**
  - BodyLength and CheckSum must match the computed values;
  - CheckSum must be exactly three digits.
- **Tags:**
  - the header tags `49`, `56`, `34` and `52` are required;
  - each message type has its own required tags (FIX 4.4 Vol. 4,
    "Req'd = Y", with Instrument's Symbol), listed in the table below;
  - a duplicate tag is an error, because repeating groups are not
    supported;
  - an empty value is an error;
  - an unknown tag is only a warning.
- **Formats:** int, SeqNum, Length, Qty (≥ 0), Price/Amt, a single-character
  char, an ISO currency, `YYYYMMDD` dates that exist, and UTC timestamps
  `YYYYMMDD-HH:MM:SS[.sss]`.
- **Enumerations:** Side(54), OrdType(40), ExecType(150), OrdStatus(39),
  TimeInForce(59), SecurityIDSource(22) and PriceType(423).
- **Unsupported message types** (anything but D, 8 and F) are an error.

| MsgType | Required | Conditional |
| --- | --- | --- |
| D NewOrderSingle | 11 ClOrdID, 55 Symbol, 54 Side, 60 TransactTime, 40 OrdType | 38 OrderQty or 152 CashOrderQty; 44 Price if OrdType 2/4; 99 StopPx if OrdType 3/4; no 44 on a market order |
| 8 ExecutionReport | 37 OrderID, 17 ExecID, 150 ExecType, 39 OrdStatus, 55 Symbol, 54 Side, 151 LeavesQty, 14 CumQty, 6 AvgPx | 32 LastQty and 31 LastPx if ExecType F (Trade) |
| F OrderCancelRequest | 41 OrigClOrdID, 11 ClOrdID, 55 Symbol, 54 Side, 60 TransactTime | 38 OrderQty or 152 CashOrderQty |

### ExecutionReport to TransactionProto (`src/fix/to-transaction.ts`)

Only a **valid** ExecutionReport with **ExecType F (Trade)** converts: one
fill is one transaction. Anything else gets a 422 with the reason, and an
invalid message also returns its validation result.

| FIX tag | TransactionProto field |
| --- | --- |
| Side(54) 1 / 2 | `transaction_type` BUY / SELL. Any other side (e.g. 5 Sell short) is refused, not forced into SELL. |
| LastQty(32) | `quantity`, an exact `DecimalValueProto` (unscaled + scale; no floats). A zero quantity is refused. |
| LastPx(31) | `price.price`, exact |
| PriceType(423) 1 / 2 | `price.price_type` PERCENTAGE / ABSOLUTE. Other values, or none, are left unset. |
| TradeDate(75) | `trade_date` |
| SettlDate(64) | `settlement_date` |
| SecurityID(48) + SecurityIDSource(22) 1 / 4 / 8 | `security.identifiers[0]` CUSIP / ISIN / EXCH_TICKER |
| otherwise Symbol(55) | `security.identifiers[0]` EXCH_TICKER, unless it is `[N/A]` |
| ExecType(150) F | `position_status` EXECUTED |

The response has these parts:

- **`transaction`**: the proto decoded back into readable fields.
- **`proto`**: `TransactionProto.serializeBinary()`, base64.
- **`mapped`**: each tag used, with the field it set.
- **`unmapped`**: every other tag in the message, with the reason it was not
  used. For example:
  - Commission(12) and Currency(15): the proto has no such field;
  - Account(1): a broker account is not a FinTekkers portfolio;
  - CumQty, LeavesQty, AvgPx and OrderQty: order-level, not this fill;
  - ClOrdID, OrderID and ExecID: there is no id field;
  - TransactTime(60): a UTC timestamp, and the proto has dates only;
  - the session header fields.
- **`notSet`**: every `TransactionProto` field left unset, with the reason.
  For example:
  - `uuid`, `as_of` and `version`: set by the ledger;
  - `portfolio`: no FIX field names one;
  - `trade_date`: unset when TradeDate is absent. It is **not** derived
    from TransactTime;
  - `price.price_type`: unset when PriceType is absent;
  - the rest of the security: only the identifier is known, so the uuid,
    product type and currency must be resolved with SecurityService before
    CreateTransaction.

### Extend here

These are marked in the source:

- **Dictionary:** more message types (G, 9, session messages), repeating
  groups (Parties 453, …) and raw data fields. You could also load a full
  QuickFIX XML dictionary (`dictionary.ts`, `parse.ts`).
- **Session checks:** sequence gaps, CompIDs, SendingTime accuracy
  (`validate.ts`).
- **Conversion:**
  - an Account → portfolio table;
  - a security lookup that fills `security.uuid`;
  - trade corrections and cancels (ExecType G/H → `is_cancelled` and a new
    version);
  - commissions as child transactions;
  - short sales (`to-transaction.ts`).
- **API:** auth, batches, or a FIX acceptor in place of HTTP (`api.ts`).

## REST API

POST bodies can take three forms:

- the raw message as `text/plain`;
- JSON `{ "message": "..." }`;
- JSON `{ "sample": "<name>" }`, to use one of the samples.

Errors are `{ "error": "..." }`:

| Status | Meaning |
| --- | --- |
| 400 | The body or the message can't be read (`cannot parse the message: ...`) |
| 404 | Unknown route or sample |
| 405 | Wrong method; the response has an `Allow` header |
| 413 | Request body over 64 KB |
| 422 | `/to-transaction` only: not a convertible fill. The body includes `validation` when the message is invalid. |

### `POST /parse`

```sh
curl -s -X POST http://127.0.0.1:5193/parse -H 'content-type: text/plain' --data-binary '8=FIX.4.4|9=5|35=0|10=163|'
```
```json
{ "delimiter": "|",
  "fields": [ { "tag": 8, "value": "FIX.4.4", "name": "BeginString" }, { "tag": 9, "value": "5", "name": "BodyLength" },
              { "tag": 35, "value": "0", "name": "MsgType" }, { "tag": 10, "value": "163", "name": "CheckSum" } ],
  "trailingDelimiter": true, "beginString": "FIX.4.4", "msgType": "0", "msgTypeName": "Heartbeat",
  "bodyLength": { "declared": 5, "computed": 5 }, "checksum": { "declared": "163", "computed": "163" } }
```

### `POST /validate`

Answers 200 whether or not the message is valid. The verdict is the data.

```sh
curl -s -X POST http://127.0.0.1:5193/validate -H 'content-type: application/json' -d '{"sample":"bad-body-length"}'
```
```json
{ "valid": false, "msgType": "F", "msgTypeName": "OrderCancelRequest",
  "errors": [ { "code": "BODY_LENGTH", "tag": 9, "message": "BodyLength(9) is 175 but the body is 172 bytes" } ],
  "warnings": [], "bodyLength": { "declared": 175, "computed": 172 }, "checksum": { "declared": "249", "computed": "249" } }
```

### `POST /to-transaction`

```sh
curl -s -X POST http://127.0.0.1:5193/to-transaction -H 'content-type: application/json' -d '{"sample":"execution-report-partial-fill"}'
```
```json
{ "transaction": { "objectType": "OBJECT_TYPE_TRANSACTION", "transactionType": "BUY", "quantity": "200",
    "price": { "price": "100.04", "priceType": "UNKNOWN_PRICE_TYPE" }, "tradeDate": "2026-12-07", "settlementDate": "2026-12-08",
    "security": { "identifiers": [ { "type": "EXCH_TICKER", "value": "DEMO" } ] }, "positionStatus": "EXECUTED", "isCancelled": false },
  "proto": "CBBaDwgM0gIKCAMqBERFTU8wAWABagRaAgDIcgoIC1IGWgInFGACegcI6g8QDBgHggEHCOoPEAwYCMgBAw==",
  "mapped": [ { "tag": 54, "name": "Side", "value": "1", "field": "transaction_type", "note": "BUY" }, … ],
  "unmapped": [ { "tag": 12, "name": "Commission", "value": "1.50", "reason": "TransactionProto has no fee or commission field" }, … ],
  "notSet": [ { "field": "portfolio", "reason": "no FIX field names a FinTekkers portfolio; Account(1), if sent, needs a mapping" }, … ] }
```

```sh
curl -s -w ' %{http_code}\n' -X POST http://127.0.0.1:5193/to-transaction -H 'content-type: application/json' -d '{"sample":"execution-report-short-sale"}'
# {"error": "Side(54) is 5 (Sell short): TransactionTypeProto has no matching type. Only 1 (Buy) and 2 (Sell) map, to BUY and SELL"} 422
```

### `GET /samples`, `GET /samples/:name`, `GET /openapi.json`

`GET /samples` lists the samples, with what each should do.
`GET /samples/:name` returns one sample, with its message.

| Sample | What it is | Validates | Converts |
| --- | --- | --- | --- |
| `new-order-single-limit` | D: buy 500 DEMO, limit 100.05 (`\|`) | yes | no (D) |
| `new-order-single-market-soh` | D: sell 300 DEMO at market (SOH) | yes | no (D) |
| `execution-report-partial-fill` | 8: 200 of 500 DEMO @ 100.04, with commission, venue, currency | yes | **yes** |
| `execution-report-bond-fill` | 8: sell 1,000,000 face of made-up `SYNTH0001` (CUSIP source) @ 99.84375 % of par | yes | **yes** |
| `execution-report-new` | 8: acknowledgement (ExecType 0) | yes | no (not a fill) |
| `execution-report-short-sale` | 8: fill with Side 5 | yes | no (Side 5) |
| `order-cancel-request` | F: cancel ORD-1001 | yes | no (F) |
| `bad-checksum` | the limit order with CheckSum 000 | CHECKSUM | no |
| `bad-body-length` | the cancel with BodyLength 3 too high (CheckSum recomputed) | BODY_LENGTH | no |
| `missing-required-tags` | 8 without OrdStatus, LeavesQty, or LastPx on a trade | MISSING_TAG ×2, CONDITIONAL_TAG | no |
| `limit-without-price` | D with OrdType 2 and no Price | CONDITIONAL_TAG | no |

## Tests (7 Dec 2026)

| Run | Result |
| --- | --- |
| `npm test` (guard loaded) | 6 files, 58 tests passed |
| `npm run test:offline` (`sudo -n unshare -n`, loopback only) | 6 files, 58 tests passed |
| `npm run check` | `tsc --noEmit`: no errors |

### Independent checks

- **A published example.** The widely published FIX 4.2 Logon
  `8=FIX.4.2|9=65|35=A|49=SERVER|56=CLIENT|34=177|52=20090107-18:15:16|98=0|108=30|10=062|`
  gives BodyLength 65 and CheckSum 062. The validator refuses it as FIX 4.2
  and as a Logon.
- **By hand.** For `8=FIX.4.4|9=5|35=0|10=163|`, the bytes before `10=`
  sum to 545 + 172 + 214 = 931, and 931 mod 256 = 163. The test comments
  give the byte-by-byte sums.
- **Python.** A separate Python script recomputed BodyLength and CheckSum
  for all 11 samples. It agreed with every declared value, except the two
  samples broken on purpose, where it found the same errors as the
  validator (CheckSum 000 vs 162; BodyLength 175 vs 172).
- **`protoc --decode_raw`.** The `/to-transaction` proto above decodes to:
  - transaction_type 1 (BUY);
  - quantity unscaled `0x00C8` = 200, scale 0;
  - price unscaled `0x2714` = 10004, scale 2 (100.04);
  - trade date 2026-12-07 and settlement date 2026-12-08;
  - position_status 3 (EXECUTED);
  - security identifier type 1 (EXCH_TICKER), value `DEMO`.

  The tests also decode the bytes with the generated classes, not through
  the converter's own summary.

### Coverage

- **`parse.test.ts`:**
  - the checks above;
  - SOH vs `|` giving the same results;
  - UTF-8 byte counting;
  - missing 9/10;
  - field splitting;
  - every `FixParseError`.
- **`validate.test.ts`:**
  - every sample against its `expect`;
  - framing and field order;
  - the CheckSum and BodyLength formats;
  - missing header and body tags;
  - duplicates and empty values;
  - each format rule, impossible dates and currency case;
  - enums, and unknown tags as warnings;
  - the conditional rules for D, 8 and F.
- **`to-transaction.test.ts`:**
  - the partial fill and the bond fill, decoded from the bytes;
  - every tag either mapped or listed as unmapped, exactly once;
  - the reasons for commission, currency, account, venue, ids and
    TransactTime;
  - the `notSet` list;
  - SOH input;
  - no TradeDate (not derived);
  - an unsupported SecurityIDSource falling back to Symbol;
  - the PriceType mapping;
  - each refusal (invalid, D, ExecType 0, Side 5, zero quantity).
- **`samples.test.ts`:**
  - the samples are labelled synthetic, with `Text(58)` on every message;
  - they cover D, 8, F and both delimiters;
  - the `converts` flags hold.
- **`api.test.ts`:**
  - every route, over loopback, in its text/plain and JSON forms;
  - 400, 404, 405, 413 and 422.
- **`offline-guard.test.ts`:** the guard.

`npm run dev` was also run inside the namespace
(`sh scripts/test-offline.sh sh <script>`):

- curl to fintekkers.org failed, as expected;
- the server served normally;
- the curl examples above are pasted from that run.
