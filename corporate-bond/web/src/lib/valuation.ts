/**
 * MockRepos: ui-service's src/lib/valuation.ts trimmed to the path
 * /free/corporate-bond/crwv-2030 uses: RunCorporateBondMeasures and what it
 * calls (priceSecurity, runValuationCore, parseCashflows,
 * directedQuantityInput). Those parts are verbatim apart from:
 * - the imports: ledger-models loads through "$ledger" (shared/ledger.ts),
 *   and getServiceConnection is the mock's (./grpc-auth.ts: plaintext to the
 *   mock gRPC server, no key);
 * - `new PriceProto().setMid(...)` is `.setPrice(...)`: PriceProto field 10
 *   is `mid` in ui-service's ledger-models 1.1.64 and `price` in the 1.1.77
 *   pinned here (same field number, same bytes on the wire);
 * - priceSecurity's broker CPI-U and FRN fixings fallbacks (brokerCpi,
 *   fetchFixings) are replaced by `missingSource`, which throws: this page's
 *   fixed-coupon bond needs neither, and they would pull in the CPI and
 *   fixings modules.
 * The bond, TIPS and FRN calculators, LookupCurrentCpi and the error
 * mapping were removed.
 */
import {
  InflationIndexInput,
  LocalDateProto,
  MeasureMapEntry,
  MeasureProto,
  PositionProto,
  PriceProto,
  ProductInput,
  ReferenceRateFixingProto,
  RequestOperationTypeProto,
  SecurityProto,
  stampOwn,
  ValuationClient,
  ValuationRequestProto,
  ValuationRequests,
  type ValuationResponseProto,
  ZonedDateTime,
} from "$ledger";
import grpc from "@grpc/grpc-js";
import {
  armFor,
  checkProductInput,
  forSecurity,
  measuresForArm,
  requiredMarketData,
  type MarketData,
} from "$lib/productInputs";
import { getServiceConnection } from "$lib/grpc-auth";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";

export interface CashflowEntry {
  date: string;
  fvAmount: string;
  pvAmount: string;
  couponRate?: string;
  /** TIPS rows only: the row's index ratio (CashflowProto.index_ratio). */
  indexRatio?: string;
}

function parseCashflows(response: any): CashflowEntry[] {
  const cashflows: CashflowEntry[] = [];
  const cfList = response.getCashflowsList?.() ?? [];
  for (const cf of cfList) {
    const d = cf.getCashflowDate?.();
    if (!d) continue;
    const date = `${d.getYear()}-${String(d.getMonth()).padStart(
      2,
      "0"
    )}-${String(d.getDay()).padStart(2, "0")}`;
    const fvAmount = fromDecimalProto(cf.getFvAmount()) ?? "0";
    const pvAmount = fromDecimalProto(cf.getPvAmount()) ?? "0";
    const couponRate = fromDecimalProto(cf.getCouponRate?.());
    const indexRatio = fromDecimalProto(cf.getIndexRatio?.());
    cashflows.push({
      date,
      fvAmount,
      pvAmount,
      ...(couponRate != null ? { couponRate } : {}),
      ...(indexRatio ? { indexRatio } : {}),
    });
  }
  return cashflows;
}

// ---------------------------------------------------------------------------
// Shared core (#210)
// ---------------------------------------------------------------------------

/**
 * US-354: ValuationRequestProto.settlement_convention (LM-509). The service
 * derives the settlement date from it on its own calendar; nothing here
 * computes a date.
 */
export interface SettlementConventionInput {
  /** YYYY-MM-DD. */
  tradeDate: string;
  lagBusinessDays: number;
  /** e.g. "US_SIFMA". */
  calendarId: string;
}

/** US-354: optional extras for one valuation call. Without them the request
 * and the call are exactly as before. */
export interface ValuationCallOptions {
  settlement?: SettlementConventionInput;
  /** A gRPC deadline this many milliseconds from the call. */
  deadlineMs?: number;
}

function localDate(iso: string): LocalDateProto {
  const [year, month, day] = iso.split("-").map((part) => Number(part));
  return new LocalDateProto().setYear(year).setMonth(month).setDay(day);
}

/**
 * Send a ValuationRequestProto to the service. Caller assembles the
 * ProductInput + measure list; this just handles the request envelope and
 * the (callback-style) gRPC call.
 */
export async function runValuationCore(
  productInput: ProductInput,
  measures: number[],
  apiKey?: string,
  asOf: ZonedDateTime = ZonedDateTime.now(),
  positionInput?: PositionProto,
  options: ValuationCallOptions = {}
): Promise<ValuationResponseProto> {
  const request = new ValuationRequestProto();
  stampOwn(request);
  request.setOperationType(RequestOperationTypeProto.GET);
  request.setAsofDatetime(asOf.toProto());
  request.setProductInput(productInput);
  measures.forEach((m) => request.addMeasures(m));
  if (positionInput) request.setPositionInput(positionInput);
  if (options.settlement) {
    request.setSettlementConvention(
      ValuationRequests.settlementConvention(
        localDate(options.settlement.tradeDate),
        options.settlement.lagBusinessDays,
        options.settlement.calendarId
      )
    );
  }

  const conn = getServiceConnection(apiKey);
  const client = new ValuationClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });

  return new Promise((resolve, reject) => {
    const done = (err: grpc.ServiceError | null, response: any) => {
      if (err) reject(err);
      else resolve(response);
    };
    if (options.deadlineMs === undefined) {
      client.runValuation(request, done);
    } else {
      client.runValuation(
        request,
        new grpc.Metadata(),
        { deadline: Date.now() + options.deadlineMs },
        done
      );
    }
  });
}

/** Where a page's market data comes from when the security's arm needs it. */
type MarketDataSources = {
  cpi?: () => Promise<InflationIndexInput | undefined>;
  fixings?: () => Promise<ReferenceRateFixingProto[]>;
};

/** MockRepos: stands in for brokerCpi / fetchFixings (see the header). */
function missingSource(kind: string): never {
  throw new Error(`${kind} market data is not available in this mock`);
}

/**
 * Value `security` (US-303). ledger-models' forSecurity picks the arm from
 * the security itself, whichever page asked; requiredMarketData says which
 * market data to gather first. Throws the builder's UnmappedProductTypeError
 * or MissingMarketDataError, or checkProductInput's error, before any
 * request is sent; there is no other path to the valuation client.
 */
async function priceSecurity(
  security: SecurityProto,
  price: string,
  measures: number[],
  apiKey?: string,
  opts: {
    asOf?: ZonedDateTime;
    position?: PositionProto;
    sources?: MarketDataSources;
    /** US-328: TipsInput.assumed_inflation_rate, percent a year. */
    assumedInflationRate?: string;
  } & ValuationCallOptions = {}
) {
  const asOf = opts.asOf ?? ZonedDateTime.now();
  const marketData: MarketData = {};
  for (const kind of requiredMarketData(security)) {
    // MockRepos: the broker CPI-U and FRN fixings lookups are not part of
    // this page (a fixed-coupon corporate bond needs neither); a caller
    // that needs them must pass them in `opts.sources`.
    if (kind === "CPI_U") {
      marketData.cpi = await (opts.sources?.cpi?.() ?? missingSource(kind));
    } else if (kind === "FRN_FIXINGS") {
      marketData.fixings = await (opts.sources?.fixings?.() ??
        missingSource(kind));
    }
  }
  const productInput = forSecurity(
    security,
    new PriceProto().setPrice(toDecimalProto(price)),
    marketData
  );
  // US-328: set on the built TIPS arm, before validation. Its home is
  // ledger-models' MarketData once a second consumer needs it (the soft ask
  // on US-328); until then this page is the only one.
  if (opts.assumedInflationRate !== undefined) {
    const tips = productInput.getTips();
    if (!tips) {
      throw new Error("An assumed inflation rate applies to a TIPS only.");
    }
    tips.setAssumedInflationRate(toDecimalProto(opts.assumedInflationRate));
  }
  checkProductInput(productInput);

  // valuation-service rejects a whole request that asks an arm for a measure
  // it doesn't compute, so a page sends only its own measures that are in
  // ledger-models' list for the built arm (LM-427); the rest stay blank.
  const supported: number[] = measuresForArm(armFor(security));
  const sent = measures.filter((m) => supported.includes(m));
  if (sent.length === 0) {
    throw new Error(
      "None of this calculator's measures apply to this security."
    );
  }
  return runValuationCore(productInput, sent, apiKey, asOf, opts.position, {
    settlement: opts.settlement,
    deadlineMs: opts.deadlineMs,
  });
}

/** position_input with one DIRECTED_QUANTITY: the face amount MARKET_VALUE
 * values. */
function directedQuantityInput(quantity: string): PositionProto {
  const position = new PositionProto();
  stampOwn(position);
  position.addMeasures(
    new MeasureMapEntry()
      .setMeasure(MeasureProto.DIRECTED_QUANTITY)
      .setMeasureDecimalValue(toDecimalProto(quantity))
  );
  return position;
}

/** US-354: one corporate bond valuation's results, as the service sent them. */
export interface BondMeasuresResult {
  /** ValuationResponseProto.settlement_date, ISO; absent when unset. */
  settlementDate?: string;
  values: Map<number, string | undefined>;
  cashflows: CashflowEntry[];
}

/**
 * US-354: value `security` at `cleanPrice` for exactly `measures` (those the
 * security's arm computes), settling `tradeDate` T+1 on the US_SIFMA calendar
 * (valuation-service derives the date). `directedQuantity` is the position's
 * face: ACCRUED_INTEREST and DV01 are in dollars for it. Throws on any
 * failure, including a passed `deadlineMs`.
 */
export async function RunCorporateBondMeasures(
  security: SecurityProto,
  cleanPrice: string,
  tradeDate: string,
  measures: number[],
  apiKey: string | undefined,
  options: { directedQuantity: string; deadlineMs?: number }
): Promise<BondMeasuresResult> {
  const response = await priceSecurity(security, cleanPrice, measures, apiKey, {
    position: directedQuantityInput(options.directedQuantity),
    settlement: { tradeDate, lagBusinessDays: 1, calendarId: "US_SIFMA" },
    deadlineMs: options.deadlineMs,
  });
  const values = new Map<number, string | undefined>();
  response.getMeasureResultsList().forEach((entry) => {
    values.set(
      entry.getMeasure(),
      fromDecimalProto(entry.getMeasureDecimalValue())
    );
  });
  const settled = response.getSettlementDate();
  return {
    ...(settled && settled.getYear()
      ? {
          settlementDate: `${settled.getYear()}-${String(
            settled.getMonth()
          ).padStart(2, "0")}-${String(settled.getDay()).padStart(2, "0")}`,
        }
      : {}),
    values,
    cashflows: parseCashflows(response),
  };
}
