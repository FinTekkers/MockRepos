/**
 * ExecutionReport fill -> FinTekkers TransactionProto (ledger-models 1.1.77).
 *
 * Only a valid FIX 4.4 ExecutionReport with ExecType F (Trade) converts:
 * one fill is one transaction. Each field is either mapped from a tag that
 * means the same thing, or left unset and listed with the reason. Nothing
 * is guessed: there is no default portfolio, no uuid, no as_of, and no
 * trade date derived from TransactTime.
 *
 *   Side(54) 1 / 2           -> transaction_type BUY / SELL (other sides are rejected)
 *   LastQty(32)              -> quantity (exact decimal)
 *   LastPx(31)               -> price.price (exact decimal)
 *   PriceType(423) 1 / 2     -> price.price_type PERCENTAGE / ABSOLUTE
 *   TradeDate(75)            -> trade_date
 *   SettlDate(64)            -> settlement_date
 *   SecurityID(48) + SecurityIDSource(22) 1 / 4 / 8
 *                            -> security.identifiers[0] CUSIP / ISIN / EXCH_TICKER
 *   (else) Symbol(55)        -> security.identifiers[0] EXCH_TICKER
 *   ExecType(150) F          -> position_status EXECUTED
 *
 * The result lists every tag of the message as mapped or unmapped (with
 * the reason), and every TransactionProto field left unset (with the
 * reason). The proto is returned as base64 and decoded back into a readable
 * summary, so the summary is what the bytes say.
 *
 * Extend here: an Account -> portfolio table, a security lookup
 * (SecurityService.Search by identifier, to fill security.uuid), trade
 * corrections and cancels (ExecType G / H -> is_cancelled and a new
 * version), commissions as child transactions, and short sales.
 */
import {
  IdentifierProto,
  IdentifierTypeProto,
  LocalDateProto,
  ObjectTypeProto,
  PositionStatusProto,
  PriceProto,
  PriceTypeProto,
  SecurityProto,
  TransactionProto,
  TransactionTypeProto,
  decodeDecimal,
  encodeDecimal,
  parseDecimalString,
  toCanonicalString,
  type TransactionMsg,
} from "../../shared/ledger.js";
import { ENUMS, tagName } from "./dictionary.js";
import type { ParsedMessage } from "./parse.js";
import { validate, type ValidationResult } from "./validate.js";

export interface MappedTag {
  tag: number;
  name: string;
  value: string;
  field: string;
  note?: string;
}

export interface UnmappedTag {
  tag: number;
  name?: string;
  value: string;
  reason: string;
}

export interface UnsetField {
  field: string;
  reason: string;
}

export interface TransactionSummary {
  objectType: string;
  transactionType: string;
  quantity: string;
  price: { price: string; priceType: string };
  tradeDate: string | null;
  settlementDate: string | null;
  security: { identifiers: { type: string; value: string }[] } | null;
  positionStatus: string;
  isCancelled: boolean;
}

export interface Conversion {
  transaction: TransactionSummary;
  /** TransactionProto.serializeBinary(), base64. */
  proto: string;
  mapped: MappedTag[];
  unmapped: UnmappedTag[];
  notSet: UnsetField[];
}

/** The message cannot become a transaction; answered as HTTP 422. */
export class ConversionError extends Error {
  constructor(
    message: string,
    readonly validation?: ValidationResult,
  ) {
    super(message);
    this.name = "ConversionError";
  }
}

const SIDE_TO_TYPE: Record<string, number> = { "1": TransactionTypeProto.BUY, "2": TransactionTypeProto.SELL };
const PRICE_TYPE: Record<string, number> = { "1": PriceTypeProto.PERCENTAGE, "2": PriceTypeProto.ABSOLUTE };
const ID_SOURCE: Record<string, number> = {
  "1": IdentifierTypeProto.CUSIP,
  "4": IdentifierTypeProto.ISIN,
  "8": IdentifierTypeProto.EXCH_TICKER,
};

const SESSION = "session-level header field, not trade data";
const ORDER_LEVEL = "order-level, not this fill: the transaction is the fill (LastQty/LastPx)";
const NO_ID_FIELD =
  "TransactionProto has no field for order or execution ids (trade_name is free text and is left unset)";

/** Why a present tag is not mapped (default: no TransactionProto field). */
const UNMAPPED_REASONS: Record<number, string> = {
  8: "framing",
  9: "framing",
  10: "framing",
  35: "framing (it is an ExecutionReport)",
  49: SESSION,
  56: SESSION,
  34: SESSION,
  52: SESSION,
  43: SESSION,
  97: SESSION,
  122: SESSION,
  1: "a broker account, not a FinTekkers portfolio: portfolio needs an Account -> portfolio mapping (left unset)",
  6: ORDER_LEVEL,
  14: ORDER_LEVEL,
  151: ORDER_LEVEL,
  38: ORDER_LEVEL,
  152: ORDER_LEVEL,
  39: ORDER_LEVEL,
  40: ORDER_LEVEL,
  44: ORDER_LEVEL,
  59: ORDER_LEVEL,
  99: ORDER_LEVEL,
  11: NO_ID_FIELD,
  37: NO_ID_FIELD,
  17: NO_ID_FIELD,
  41: NO_ID_FIELD,
  12: "TransactionProto has no fee or commission field",
  13: "TransactionProto has no fee or commission field",
  15: "TransactionProto and PriceProto have no currency field; the security's settlement currency comes from the security master",
  30: "TransactionProto has no execution venue field",
  58: "free text",
  60: "a UTC execution timestamp: TransactionProto has dates only, and as_of is set by the ledger. trade_date is not derived from it",
  167: "the product type comes from the security master, not the fill",
  381: "a derived amount; TransactionProto has no gross amount field",
};

const enumName = (e: Record<string, string | number>, v: number) => Object.keys(e).find((k) => e[k] === v) ?? String(v);

function localDate(yyyymmdd: string) {
  return new LocalDateProto()
    .setYear(Number(yyyymmdd.slice(0, 4)))
    .setMonth(Number(yyyymmdd.slice(4, 6)))
    .setDay(Number(yyyymmdd.slice(6, 8)));
}

const decimal = (s: string) => encodeDecimal(parseDecimalString(s));

export function executionReportToTransaction(msg: ParsedMessage): Conversion {
  const validation = validate(msg);
  if (!validation.valid) throw new ConversionError("the message is not a valid FIX 4.4 message", validation);
  if (msg.msgType !== "8") {
    throw new ConversionError(
      `MsgType(35) is ${msg.msgType} (${msg.msgTypeName}); only an ExecutionReport (8) converts`,
    );
  }
  const tags = new Map(msg.fields.map((f) => [f.tag, f.value]));
  const get = (t: number) => tags.get(t);
  const execType = get(150) as string;
  if (execType !== "F") {
    throw new ConversionError(
      `ExecType(150) is ${execType} (${ENUMS[150][execType]}): not a fill. Only ExecType F (Trade) becomes a transaction`,
    );
  }
  const side = get(54) as string;
  if (!(side in SIDE_TO_TYPE)) {
    throw new ConversionError(
      `Side(54) is ${side} (${ENUMS[54][side]}): TransactionTypeProto has no matching type. Only 1 (Buy) and 2 (Sell) map, to BUY and SELL`,
    );
  }
  if (parseDecimalString(get(32) as string).unscaled === 0n) {
    throw new ConversionError("LastQty(32) is 0: a fill needs a quantity");
  }

  const mapped: MappedTag[] = [];
  const used = new Set<number>();
  const map = (tag: number, field: string, note?: string) => {
    used.add(tag);
    mapped.push({
      tag,
      name: tagName(tag) ?? String(tag),
      value: get(tag) as string,
      field,
      ...(note ? { note } : {}),
    });
  };
  const notSet: UnsetField[] = [
    { field: "uuid", reason: "assigned when the transaction is created in the ledger" },
    { field: "as_of", reason: "set by the ledger (bitemporal record time)" },
    { field: "version, valid_from, valid_to", reason: "set by the ledger" },
    { field: "portfolio", reason: "no FIX field names a FinTekkers portfolio; Account(1), if sent, needs a mapping" },
    { field: "strategy_allocation", reason: "no FIX source" },
    { field: "trade_name", reason: "no FIX source (ClOrdID / ExecID are ids, not trade names)" },
    { field: "childTransactions", reason: "no FIX source" },
  ];
  const extraUnmapped: UnmappedTag[] = [];

  const tx: TransactionMsg = new TransactionProto()
    .setObjectType(ObjectTypeProto.OBJECT_TYPE_TRANSACTION)
    .setTransactionType(SIDE_TO_TYPE[side])
    .setQuantity(decimal(get(32) as string))
    .setPositionStatus(PositionStatusProto.EXECUTED)
    .setIsCancelled(false);
  map(54, "transaction_type", side === "1" ? "BUY" : "SELL");
  map(32, "quantity");
  map(150, "position_status", "EXECUTED: ExecType F is an executed trade");

  // Price.
  const price = new PriceProto().setObjectType(ObjectTypeProto.OBJECT_TYPE_PRICE).setPrice(decimal(get(31) as string));
  map(31, "price.price");
  const pt = get(423);
  if (pt !== undefined && pt in PRICE_TYPE) {
    price.setPriceType(PRICE_TYPE[pt]);
    map(423, "price.price_type", enumName(PriceTypeProto, PRICE_TYPE[pt]));
  } else {
    notSet.push({
      field: "price.price_type",
      reason:
        pt === undefined
          ? "PriceType(423) not sent; the price's units are not stated"
          : `PriceType(423) ${pt} (${ENUMS[423][pt]}) has no PriceTypeProto equivalent here`,
    });
  }
  notSet.push({
    field: "price.security, price.as_of",
    reason: "the price is this fill's; its security is the transaction's",
  });
  tx.setPrice(price);

  // Dates.
  if (get(75) !== undefined) {
    tx.setTradeDate(localDate(get(75) as string));
    map(75, "trade_date");
  } else {
    notSet.push({
      field: "trade_date",
      reason: "TradeDate(75) not sent (not derived from TransactTime(60), which is UTC)",
    });
  }
  if (get(64) !== undefined) {
    tx.setSettlementDate(localDate(get(64) as string));
    map(64, "settlement_date");
  } else {
    notSet.push({ field: "settlement_date", reason: "SettlDate(64) not sent (no settlement cycle is assumed)" });
  }

  // Security: an identifier only; the ledger security is looked up by it.
  const idValue = get(48);
  const idSource = get(22);
  let identifier: InstanceType<typeof IdentifierProto> | undefined;
  if (idValue !== undefined && idSource !== undefined && idSource in ID_SOURCE) {
    identifier = new IdentifierProto()
      .setObjectType(ObjectTypeProto.OBJECT_TYPE_IDENTIFIER)
      .setIdentifierValue(idValue)
      .setIdentifierType(ID_SOURCE[idSource]);
    map(48, "security.identifiers[0].identifier_value");
    map(22, "security.identifiers[0].identifier_type", enumName(IdentifierTypeProto, ID_SOURCE[idSource]));
  } else if (idValue !== undefined || idSource !== undefined) {
    const why =
      idSource === undefined
        ? "SecurityID(48) without SecurityIDSource(22) cannot be typed"
        : idValue === undefined
          ? "SecurityIDSource(22) without SecurityID(48)"
          : `SecurityIDSource(22) ${idSource} (${ENUMS[22][idSource] ?? "unknown"}) has no IdentifierTypeProto here; CUSIP (1), ISIN (4) and exchange symbol (8) map`;
    for (const t of [48, 22]) {
      if (get(t) !== undefined) {
        used.add(t);
        extraUnmapped.push({ tag: t, name: tagName(t), value: get(t) as string, reason: why });
      }
    }
  }
  const symbol = get(55) as string;
  if (!identifier && symbol !== "[N/A]") {
    identifier = new IdentifierProto()
      .setObjectType(ObjectTypeProto.OBJECT_TYPE_IDENTIFIER)
      .setIdentifierValue(symbol)
      .setIdentifierType(IdentifierTypeProto.EXCH_TICKER);
    map(55, "security.identifiers[0]", "Symbol taken as an exchange ticker (EXCH_TICKER)");
  } else {
    used.add(55);
    extraUnmapped.push({
      tag: 55,
      name: "Symbol",
      value: symbol,
      reason: identifier
        ? "informational: the security is identified by SecurityID(48)"
        : "Symbol is [N/A] and there is no usable SecurityID",
    });
  }
  if (identifier) {
    tx.setSecurity(
      new SecurityProto().setObjectType(ObjectTypeProto.OBJECT_TYPE_SECURITY).setIdentifiersList([identifier]),
    );
    notSet.push({
      field: "security (all but identifiers)",
      reason:
        "only the identifier is known: resolve the security (uuid, product type, currency) with SecurityService before CreateTransaction",
    });
  } else {
    notSet.push({ field: "security", reason: "no usable identifier in the message" });
  }

  const unmapped: UnmappedTag[] = [
    ...msg.fields
      .filter((f) => !used.has(f.tag))
      .map((f) => ({
        tag: f.tag,
        ...(f.name ? { name: f.name } : {}),
        value: f.value,
        reason: UNMAPPED_REASONS[f.tag] ?? "no TransactionProto field for this tag",
      })),
    ...extraUnmapped,
  ];

  const bytes = tx.serializeBinary();
  return {
    transaction: summarize(TransactionProto.deserializeBinary(bytes)),
    proto: Buffer.from(bytes).toString("base64"),
    mapped,
    unmapped,
    notSet,
  };
}

const isoDate = (d: InstanceType<typeof LocalDateProto> | undefined) =>
  d ? `${d.getYear()}-${String(d.getMonth()).padStart(2, "0")}-${String(d.getDay()).padStart(2, "0")}` : null;

/** A readable view of a TransactionProto (only the fields this converter sets). */
export function summarize(tx: TransactionMsg): TransactionSummary {
  const price = tx.getPrice();
  const security = tx.getSecurity();
  return {
    objectType: enumName(ObjectTypeProto, tx.getObjectType()),
    transactionType: enumName(TransactionTypeProto, tx.getTransactionType()),
    quantity: toCanonicalString(decodeDecimal(tx.getQuantity()!)),
    price: {
      price: price?.hasPrice() ? toCanonicalString(decodeDecimal(price.getPrice()!)) : "",
      priceType: enumName(PriceTypeProto, price?.getPriceType() ?? 0),
    },
    tradeDate: isoDate(tx.getTradeDate()),
    settlementDate: isoDate(tx.getSettlementDate()),
    security: security
      ? {
          identifiers: security.getIdentifiersList().map((i) => ({
            type: enumName(IdentifierTypeProto, i.getIdentifierType()),
            value: i.getIdentifierValue(),
          })),
        }
      : null,
    positionStatus: enumName(PositionStatusProto, tx.getPositionStatus()),
    isCancelled: tx.getIsCancelled(),
  };
}
