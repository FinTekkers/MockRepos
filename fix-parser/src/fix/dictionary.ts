/**
 * The slice of the FIX 4.4 dictionary this starter knows: tag names, field
 * types, a few enumerations, and the required tags of the three message
 * types it validates (NewOrderSingle D, ExecutionReport 8,
 * OrderCancelRequest F). Taken from the FIX 4.4 specification (Volume 4
 * for the messages, Volume 6 for the fields).
 *
 * Extend here: more message types (OrderCancelReplaceRequest G,
 * OrderCancelReject 9, session messages), more tags and enums, repeating
 * groups (Parties 453, ...), or load a full QuickFIX-style XML dictionary
 * instead of these tables.
 */

export const BEGIN_STRING = "FIX.4.4";

export type FieldType =
  "int" | "seqnum" | "length" | "qty" | "price" | "amt" | "utc" | "date" | "char" | "string" | "currency";

export interface TagInfo {
  name: string;
  type: FieldType;
}

export const TAGS: Record<number, TagInfo> = {
  1: { name: "Account", type: "string" },
  6: { name: "AvgPx", type: "price" },
  8: { name: "BeginString", type: "string" },
  9: { name: "BodyLength", type: "length" },
  10: { name: "CheckSum", type: "string" },
  11: { name: "ClOrdID", type: "string" },
  12: { name: "Commission", type: "amt" },
  13: { name: "CommType", type: "char" },
  14: { name: "CumQty", type: "qty" },
  15: { name: "Currency", type: "currency" },
  17: { name: "ExecID", type: "string" },
  21: { name: "HandlInst", type: "char" },
  22: { name: "SecurityIDSource", type: "string" },
  30: { name: "LastMkt", type: "string" },
  31: { name: "LastPx", type: "price" },
  32: { name: "LastQty", type: "qty" },
  34: { name: "MsgSeqNum", type: "seqnum" },
  35: { name: "MsgType", type: "string" },
  37: { name: "OrderID", type: "string" },
  38: { name: "OrderQty", type: "qty" },
  39: { name: "OrdStatus", type: "char" },
  40: { name: "OrdType", type: "char" },
  41: { name: "OrigClOrdID", type: "string" },
  43: { name: "PossDupFlag", type: "char" },
  44: { name: "Price", type: "price" },
  48: { name: "SecurityID", type: "string" },
  49: { name: "SenderCompID", type: "string" },
  52: { name: "SendingTime", type: "utc" },
  54: { name: "Side", type: "char" },
  55: { name: "Symbol", type: "string" },
  56: { name: "TargetCompID", type: "string" },
  58: { name: "Text", type: "string" },
  59: { name: "TimeInForce", type: "char" },
  60: { name: "TransactTime", type: "utc" },
  64: { name: "SettlDate", type: "date" },
  75: { name: "TradeDate", type: "date" },
  97: { name: "PossResend", type: "char" },
  99: { name: "StopPx", type: "price" },
  98: { name: "EncryptMethod", type: "int" },
  103: { name: "OrdRejReason", type: "int" },
  108: { name: "HeartBtInt", type: "int" },
  122: { name: "OrigSendingTime", type: "utc" },
  150: { name: "ExecType", type: "char" },
  151: { name: "LeavesQty", type: "qty" },
  152: { name: "CashOrderQty", type: "qty" },
  167: { name: "SecurityType", type: "string" },
  381: { name: "GrossTradeAmt", type: "amt" },
  423: { name: "PriceType", type: "int" },
};

export const tagName = (tag: number): string | undefined => TAGS[tag]?.name;

export const MSG_TYPES: Record<string, string> = {
  "0": "Heartbeat",
  A: "Logon",
  D: "NewOrderSingle",
  "8": "ExecutionReport",
  F: "OrderCancelRequest",
  G: "OrderCancelReplaceRequest",
  "9": "OrderCancelReject",
};

/** Message types this starter validates. */
export const SUPPORTED_MSG_TYPES = ["D", "8", "F"] as const;

/** Standard header tags that are required on every message (besides 8, 9, 35). */
export const REQUIRED_HEADER = [49, 56, 34, 52];

/**
 * Required body tags per message type (FIX 4.4 Volume 4, "Req'd = Y"),
 * Instrument's Symbol included. Conditionally required tags are in
 * validate.ts (conditionalRules).
 */
export const REQUIRED_BODY: Record<string, number[]> = {
  // NewOrderSingle: ClOrdID, Side, TransactTime, OrdType, Symbol
  // (+ OrderQty or CashOrderQty, + Price for limit types: conditional).
  D: [11, 55, 54, 60, 40],
  // ExecutionReport: OrderID, ExecID, ExecType, OrdStatus, Symbol, Side,
  // LeavesQty, CumQty, AvgPx (+ LastQty/LastPx on a trade: conditional).
  "8": [37, 17, 150, 39, 55, 54, 151, 14, 6],
  // OrderCancelRequest: OrigClOrdID, ClOrdID, Symbol, Side, TransactTime
  // (+ OrderQty or CashOrderQty: conditional).
  F: [41, 11, 55, 54, 60],
};

/** Enumerated values checked by the validator (value -> meaning). */
export const ENUMS: Record<number, Record<string, string>> = {
  54: {
    "1": "Buy",
    "2": "Sell",
    "3": "Buy minus",
    "4": "Sell plus",
    "5": "Sell short",
    "6": "Sell short exempt",
    "7": "Undisclosed",
    "8": "Cross",
    "9": "Cross short",
    A: "Cross short exempt",
    B: "As defined",
    C: "Opposite",
    D: "Subscribe",
    E: "Redeem",
    F: "Lend",
    G: "Borrow",
  },
  40: {
    "1": "Market",
    "2": "Limit",
    "3": "Stop",
    "4": "Stop limit",
    "6": "With or without",
    "7": "Limit or better",
    "8": "Limit with or without",
    "9": "On basis",
    D: "Previously quoted",
    E: "Previously indicated",
    G: "Forex swap",
    I: "Funari",
    J: "Market if touched",
    K: "Market with leftover as limit",
    L: "Previous fund valuation point",
    M: "Next fund valuation point",
    P: "Pegged",
  },
  150: {
    "0": "New",
    "3": "Done for day",
    "4": "Canceled",
    "5": "Replaced",
    "6": "Pending cancel",
    "7": "Stopped",
    "8": "Rejected",
    "9": "Suspended",
    A: "Pending new",
    B: "Calculated",
    C: "Expired",
    D: "Restated",
    E: "Pending replace",
    F: "Trade",
    G: "Trade correct",
    H: "Trade cancel",
    I: "Order status",
  },
  39: {
    "0": "New",
    "1": "Partially filled",
    "2": "Filled",
    "3": "Done for day",
    "4": "Canceled",
    "5": "Replaced",
    "6": "Pending cancel",
    "7": "Stopped",
    "8": "Rejected",
    "9": "Suspended",
    A: "Pending new",
    B: "Calculated",
    C: "Expired",
    D: "Accepted for bidding",
    E: "Pending replace",
  },
  59: {
    "0": "Day",
    "1": "Good till cancel",
    "2": "At the opening",
    "3": "Immediate or cancel",
    "4": "Fill or kill",
    "5": "Good till crossing",
    "6": "Good till date",
    "7": "At the close",
  },
  22: {
    "1": "CUSIP",
    "2": "SEDOL",
    "3": "QUIK",
    "4": "ISIN",
    "5": "RIC",
    "6": "ISO currency",
    "7": "ISO country",
    "8": "Exchange symbol",
    "9": "CTA",
    A: "Bloomberg symbol",
    B: "Wertpapier",
    C: "Dutch",
    D: "Valoren",
    E: "Sicovam",
    F: "Belgian",
    G: "Common",
    H: "Clearing house",
    I: "ISDA/FpML",
    J: "Option price reporting authority",
  },
  423: {
    "1": "Percentage",
    "2": "Per unit",
    "3": "Fixed amount",
    "4": "Discount",
    "5": "Premium",
    "6": "Spread",
    "7": "TED price",
    "8": "TED yield",
    "9": "Yield",
    "10": "Fixed cabinet trade price",
    "11": "Variable cabinet trade price",
  },
};
