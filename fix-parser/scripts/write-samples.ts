// `npm run samples`: writes data/samples.json, the SYNTHETIC sample FIX
// messages. Not needed to run: the file is committed, and
// tests/samples.test.ts checks each sample parses and validates as its
// `expect` says. Every message carries Text(58) "SYNTHETIC SAMPLE" and
// made-up parties, ids, symbols and prices; none is a real order or fill.
// The well-formed ones are built with buildFix (src/fix/parse.ts), which
// computes BodyLength and CheckSum; the broken ones are then edited by hand
// below. No network.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildFix, checksumOf, parseFix } from "../src/fix/parse.js";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "data", "samples.json");
const TEXT: [number, string] = [58, "SYNTHETIC SAMPLE - not a real order"];
const header = (msgType: string, seq: number): [number, string][] => [
  [35, msgType],
  [49, "SYNTH-BROKER"],
  [56, "FT-DEMO"],
  [34, String(seq)],
  [52, "20261207-14:30:00.000"],
];

const nosLimit = buildFix([
  ...header("D", 101),
  [11, "ORD-1001"],
  [1, "SYNTH-ACCT-1"],
  [55, "DEMO"],
  [54, "1"],
  [60, "20261207-14:30:00.000"],
  [38, "500"],
  [40, "2"],
  [44, "100.05"],
  [59, "0"],
  TEXT,
]);
const nosMarketSoh = buildFix(
  [
    ...header("D", 102),
    [11, "ORD-1002"],
    [55, "DEMO"],
    [54, "2"],
    [60, "20261207-14:30:05.000"],
    [38, "300"],
    [40, "1"],
    TEXT,
  ],
  "SOH",
);
const erPartial = buildFix([
  ...header("8", 201),
  [37, "SYN-ORD-77"],
  [11, "ORD-1001"],
  [17, "SYN-EXEC-1"],
  [150, "F"],
  [39, "1"],
  [1, "SYNTH-ACCT-1"],
  [55, "DEMO"],
  [54, "1"],
  [38, "500"],
  [40, "2"],
  [44, "100.05"],
  [32, "200"],
  [31, "100.04"],
  [30, "XSYN"],
  [151, "300"],
  [14, "200"],
  [6, "100.04"],
  [75, "20261207"],
  [64, "20261208"],
  [60, "20261207-14:30:01.250"],
  [15, "USD"],
  [12, "1.50"],
  [13, "3"],
  TEXT,
]);
const erBond = buildFix([
  ...header("8", 202),
  [37, "SYN-ORD-88"],
  [11, "ORD-2001"],
  [17, "SYN-EXEC-9"],
  [150, "F"],
  [39, "2"],
  [55, "[N/A]"],
  [48, "SYNTH0001"],
  [22, "1"],
  [167, "TNOTE"],
  [54, "2"],
  [38, "1000000"],
  [32, "1000000"],
  [31, "99.84375"],
  [423, "1"],
  [151, "0"],
  [14, "1000000"],
  [6, "99.84375"],
  [75, "20261207"],
  [64, "20261208"],
  [60, "20261207-15:02:10.000"],
  TEXT,
]);
const erNew = buildFix([
  ...header("8", 203),
  [37, "SYN-ORD-77"],
  [11, "ORD-1001"],
  [17, "SYN-EXEC-0"],
  [150, "0"],
  [39, "0"],
  [55, "DEMO"],
  [54, "1"],
  [38, "500"],
  [151, "500"],
  [14, "0"],
  [6, "0"],
  [60, "20261207-14:30:00.100"],
  TEXT,
]);
const erShort = buildFix([
  ...header("8", 204),
  [37, "SYN-ORD-99"],
  [11, "ORD-3001"],
  [17, "SYN-EXEC-5"],
  [150, "F"],
  [39, "2"],
  [55, "DEMO"],
  [54, "5"],
  [32, "100"],
  [31, "100.10"],
  [151, "0"],
  [14, "100"],
  [6, "100.10"],
  [60, "20261207-14:40:00.000"],
  TEXT,
]);
const cancel = buildFix([
  ...header("F", 103),
  [41, "ORD-1001"],
  [11, "ORD-1003"],
  [55, "DEMO"],
  [54, "1"],
  [60, "20261207-14:31:00.000"],
  [38, "500"],
  TEXT,
]);

// Broken on purpose (the expected errors are in `expect`).
const badChecksum = nosLimit.replace(/10=\d{3}\|$/, (m) => (m === "10=000|" ? "10=001|" : "10=000|"));
// BodyLength 3 too high, with the CheckSum recomputed so only BodyLength is wrong.
const longer = cancel.replace(/\|9=(\d+)\|/, (_, n) => `|9=${Number(n) + 3}|`);
const { fields } = parseFix(longer);
const badBodyLength = longer.replace(/10=\d{3}\|$/, `10=${checksumOf(fields, fields.length - 1)}|`);
const missingTags = buildFix([
  ...header("8", 205),
  [37, "SYN-ORD-77"],
  [17, "SYN-EXEC-2"],
  [150, "F"],
  [55, "DEMO"],
  [54, "1"],
  [32, "100"],
  [14, "100"],
  [6, "100.04"],
  TEXT,
]);
const limitNoPrice = buildFix([
  ...header("D", 104),
  [11, "ORD-1004"],
  [55, "DEMO"],
  [54, "1"],
  [60, "20261207-14:32:00.000"],
  [38, "100"],
  [40, "2"],
  TEXT,
]);

const samples = [
  {
    name: "new-order-single-limit",
    description: "NewOrderSingle: buy 500 DEMO, limit 100.05, day order ('|' delimiter)",
    expect: { valid: true },
    message: nosLimit,
  },
  {
    name: "new-order-single-market-soh",
    description: "NewOrderSingle: sell 300 DEMO at market (SOH delimiter, as on the wire)",
    expect: { valid: true },
    message: nosMarketSoh,
  },
  {
    name: "execution-report-partial-fill",
    description: "ExecutionReport: partial fill, 200 of 500 DEMO @ 100.04, with commission and venue",
    expect: { valid: true, converts: true },
    message: erPartial,
  },
  {
    name: "execution-report-bond-fill",
    description:
      "ExecutionReport: full fill, sell 1,000,000 face of a made-up note (SecurityID SYNTH0001, CUSIP source) @ 99.84375 percent of par",
    expect: { valid: true, converts: true },
    message: erBond,
  },
  {
    name: "execution-report-new",
    description: "ExecutionReport: order acknowledged (ExecType 0 New); valid, but not a fill",
    expect: { valid: true, converts: false },
    message: erNew,
  },
  {
    name: "execution-report-short-sale",
    description: "ExecutionReport: a short-sale fill (Side 5); valid, but Side 5 has no TransactionTypeProto",
    expect: { valid: true, converts: false },
    message: erShort,
  },
  {
    name: "order-cancel-request",
    description: "OrderCancelRequest: cancel ORD-1001",
    expect: { valid: true },
    message: cancel,
  },
  {
    name: "bad-checksum",
    description: "The limit order with a wrong CheckSum(10)",
    expect: { valid: false, errors: ["CHECKSUM"] },
    message: badChecksum,
  },
  {
    name: "bad-body-length",
    description: "The cancel request with BodyLength(9) 3 too high",
    expect: { valid: false, errors: ["BODY_LENGTH"] },
    message: badBodyLength,
  },
  {
    name: "missing-required-tags",
    description: "ExecutionReport without OrdStatus(39), LeavesQty(151) or LastPx(31) on a trade",
    expect: { valid: false, errors: ["MISSING_TAG", "MISSING_TAG", "CONDITIONAL_TAG"] },
    message: missingTags,
  },
  {
    name: "limit-without-price",
    description: "NewOrderSingle with OrdType 2 (Limit) but no Price(44)",
    expect: { valid: false, errors: ["CONDITIONAL_TAG"] },
    message: limitNoPrice,
  },
];

const file = {
  synthetic: true,
  label:
    "SYNTHETIC sample FIX 4.4 messages: made-up parties (SYNTH-BROKER, FT-DEMO), ids, symbols (DEMO, SYNTH0001) and prices. Not real orders or market data. Each carries Text(58) 'SYNTHETIC SAMPLE'.",
  fixVersion: "FIX.4.4",
  note: "Messages with the SOH delimiter are stored with \\u0001 escapes.",
  samples,
};
writeFileSync(out, JSON.stringify(file, null, 2) + "\n");
console.log(`wrote ${samples.length} samples to ${out}`);
