/**
 * MockRepos: ui-service's src/lib/valuation.ts trimmed to the TIPS path
 * /free/tips uses: RunTipsMeasures and what it calls (priceSecurity,
 * runValuationCore, the CPI and position inputs). Those parts are verbatim
 * apart from:
 * - the imports: ledger-models loads through "$ledger" (shared/ledger.ts),
 *   and getServiceConnection is the mock's (./grpc-auth.ts: plaintext to the
 *   mock gRPC server, no key);
 * - `new PriceProto().setMid(...)` is `.setPrice(...)`: PriceProto field 10
 *   is `mid` in ui-service's ledger-models 1.1.64 and `price` in the 1.1.77
 *   pinned here (same field number, same bytes on the wire).
 * The bond, corporate bond and FRN calculators, LookupCurrentCpi and
 * RunTipsValuation (the signed-in TIPS calculator) were removed.
 */
import {
  CouponFrequencyProto,
  CouponTypeProto,
  IndexTypeProto,
  InflationIndexInput,
  LocalDateProto,
  MeasureMapEntry,
  MeasureProto,
  MonthlyIndexReading,
  MonthlyIndexReadings,
  PositionProto,
  PriceProto,
  ProductInput,
  ReferenceRateFixingProto,
  RequestOperationTypeProto,
  SecurityProto,
  stampOwn,
  TIPSBond,
  TipsExtensionProto,
  UUID,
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
import { Decimal } from "decimal.js";
import { getServiceConnection } from "$lib/grpc-auth";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";
import {
  fetchCpiReadings,
  parseSettlementDate,
  type CpiReading,
} from "$lib/cpi";
import { fetchFixings } from "$lib/fixings";
import { FetchSecurityProtoByCusip } from "$lib/security";


export interface CashflowEntry {
  date: string;
  fvAmount: string;
  pvAmount: string;
  couponRate?: string;
  /** TIPS rows only: the row's index ratio (CashflowProto.index_ratio). */
  indexRatio?: string;
}

export interface TipsCalculatorInputs {
  mode: "cusip" | "manual";
  price: string;
  // Typed by the user: sent as InflationIndexInput.reference_cpi.
  currentCpi?: string;
  // CPI-U months m-3 and m-2 from the price service (US-229): sent as
  // InflationIndexInput.readings instead of currentCpi when present.
  cpiReadings?: CpiReading[];
  settlementDate?: string; // YYYY-MM-DD, sent as asof_datetime
  // CUSIP mode
  cusip?: string;
  // Manual mode
  faceValue?: string;
  realCouponRate?: string;
  couponFrequency?: "ANNUALLY" | "SEMIANNUALLY" | "QUARTERLY" | "MONTHLY";
  referenceCpi?: string;
  issueDate?: string;
  maturityDate?: string;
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

function frequency(
  name: string | undefined,
  fallback: CouponFrequencyProto
): CouponFrequencyProto {
  return (
    CouponFrequencyProto[name as keyof typeof CouponFrequencyProto] ?? fallback
  );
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
): Promise<
  ValuationResponseProto
> {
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

/**
 * Translate raw service error strings into user-friendly messages. Most
 * errors are shared across product types ("Maturity date must be in the
 * future" applies to bonds, TIPS, FRNs alike); the per-product overrides
 * are layered on top via the optional `productSpecific` callback.
 */
function mapValuationError(
  rawMessage: string,
  productSpecific?: (msg: string) => string | null
): string {
  if (productSpecific) {
    const override = productSpecific(rawMessage);
    if (override) return override;
  }
  if (rawMessage.includes("Maturity date must be in the future")) {
    return "This security has already matured and cannot be valued.";
  }
  if (rawMessage.includes("Periods to maturity must be at least 1")) {
    return "This security matures too soon (less than one coupon period remaining).";
  }
  return rawMessage; // fall through — surface the underlying error to the user
}

/** Where a page's market data comes from when the security's arm needs it. */
type MarketDataSources = {
  cpi?: () => Promise<InflationIndexInput | undefined>;
  fixings?: () => Promise<ReferenceRateFixingProto[]>;
};

/** CPI-U readings for the as-of date, through the broker. */
async function brokerCpi(
  asOf: ZonedDateTime,
  apiKey?: string
): Promise<InflationIndexInput | undefined> {
  const date = asOf.toDateTime().toUTC().toISODate() ?? "";
  const { readings } = await fetchCpiReadings(date, apiKey);
  return readings ? cpiFromReadings(readings) : undefined;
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
    if (kind === "CPI_U") {
      marketData.cpi = await (opts.sources?.cpi?.() ?? brokerCpi(asOf, apiKey));
    } else if (kind === "FRN_FIXINGS") {
      marketData.fixings = await (opts.sources?.fixings?.() ??
        fetchFixings(security, new Date(asOf.toDateTime().toMillis()), apiKey));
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

function buildManualTipsSecurityProto(
  inputs: TipsCalculatorInputs
): SecurityProto {
  const issueDate = new Date(
    inputs.issueDate ?? new Date().toISOString().slice(0, 10)
  );
  const maturityDate = new Date(
    inputs.maturityDate ?? new Date().toISOString().slice(0, 10)
  );

  // US TIPS accrue off CPI-U; the inflation_index_type field is required on
  // the structured TipsExtensionProto. indexDate defaults to the bond's
  // issue date — the base CPI is fixed at issuance for vanilla TIPS, so the
  // issue date is the natural reference.
  const security = TIPSBond.fromPricerInputs({
    faceValue: new Decimal(inputs.faceValue ?? "0"),
    couponRate: new Decimal(inputs.realCouponRate ?? "0"),
    couponType: CouponTypeProto.FIXED,
    couponFrequency: frequency(
      inputs.couponFrequency,
      CouponFrequencyProto.SEMIANNUALLY
    ),
    issueDate,
    maturityDate,
    baseCpi: new Decimal(
      inputs.referenceCpi && inputs.referenceCpi.trim() !== ""
        ? inputs.referenceCpi
        : "0"
    ),
    indexDate: issueDate,
    inflationIndexType: IndexTypeProto.CPI_U,
  });
  stampOwn(security);
  security.setUuid(UUID.random().toUUIDProto());
  security.setAsOf(ZonedDateTime.now().toProto());
  security.setAssetClass("Fixed Income");
  security.setIssuerName("US Government");
  return security;
}

// ---------------------------------------------------------------------------
// TIPS
// ---------------------------------------------------------------------------

function hasCpiReadings(inputs: TipsCalculatorInputs): boolean {
  return (inputs.cpiReadings?.length ?? 0) > 0;
}

function validateTipsInputs(inputs: TipsCalculatorInputs): string | null {
  if (inputs.mode === "cusip" && (!inputs.cusip || !inputs.cusip.trim())) {
    return "Please enter a CUSIP to look up.";
  }
  if (!inputs.price || !inputs.price.trim()) {
    return "Please enter a price (% of par).";
  }
  // US-303: in CUSIP mode the looked-up security decides what it needs;
  // a missing CPI is the builder's MissingMarketDataError.
  if (
    inputs.mode === "manual" &&
    !hasCpiReadings(inputs) &&
    (!inputs.currentCpi || !inputs.currentCpi.trim())
  ) {
    return "Please enter the current CPI value.";
  }
  return null;
}

function cpiFromReadings(readings: CpiReading[]): InflationIndexInput {
  return new InflationIndexInput().setReadings(
    new MonthlyIndexReadings().setReadingsList(
      readings.map((r) =>
        new MonthlyIndexReading()
          .setYear(r.year)
          .setMonth(r.month)
          .setValue(toDecimalProto(r.value))
      )
    )
  );
}

/**
 * The `cpi` market data (US-229): the price service's monthly readings when
 * there are any, else the user's typed value as the reference CPI, else
 * none. Built from the generated classes only; valuation-service derives
 * REFERENCE_CPI and INDEX_RATIO from it.
 */
function buildInflationIndexInput(
  inputs: TipsCalculatorInputs
): InflationIndexInput | undefined {
  if (inputs.cpiReadings && inputs.cpiReadings.length > 0) {
    return cpiFromReadings(inputs.cpiReadings);
  }
  const typed = (inputs.currentCpi ?? "").trim();
  if (!typed) return undefined;
  return new InflationIndexInput().setReferenceCpi(toDecimalProto(typed));
}

/** Settlement date at 00:00 UTC (valuation-service reads its UTC date). */
function settlementAsOf(settlementDate?: string): ZonedDateTime | undefined {
  const d = parseSettlementDate(settlementDate?.trim());
  if (!d) return undefined;
  return ZonedDateTime.from(new Date(Date.UTC(d.year, d.month - 1, d.day)));
}

async function buildTipsSecurity(
  inputs: TipsCalculatorInputs,
  apiKey?: string,
  security?: SecurityProto
): Promise<SecurityProto> {
  const securityProto =
    inputs.mode === "cusip"
      ? security ?? (await FetchSecurityProtoByCusip(inputs.cusip!, apiKey))
      : buildManualTipsSecurityProto(inputs);

  // Reference CPI (base_cpi) override. The form's Reference CPI input is
  // rendered in both CUSIP and manual modes; the user may need to supply
  // it in CUSIP mode too because some TIPS records on the wire don't yet
  // have base_cpi populated (data-sourcing-dev's #263 face_value +
  // coupon_rate backfills didn't cover base_cpi). The CUSIP-mode proto
  // comes from a search and may or may not already carry a TipsExtension —
  // re-use the existing one when present so we don't drop index_date /
  // inflation_index_type, otherwise stamp a fresh CPI-U extension.
  if (inputs.referenceCpi && inputs.referenceCpi.trim()) {
    const tipsExt =
      securityProto.getTipsExtension() ?? new TipsExtensionProto();
    tipsExt.setBaseCpi(toDecimalProto(inputs.referenceCpi.trim()));
    if (tipsExt.getInflationIndexType() === IndexTypeProto.UNKNOWN_INDEX_TYPE) {
      tipsExt.setInflationIndexType(IndexTypeProto.CPI_U);
    }
    securityProto.setTipsExtension(tipsExt);
  }
  return securityProto;
}

/**
 * Value the TIPS page's security. The page owns its CPI: the readings its
 * load looked up, or the typed value; it never looks CPI up again here.
 */
async function priceTipsInputs(
  inputs: TipsCalculatorInputs,
  measures: number[],
  apiKey?: string,
  options: {
    security?: SecurityProto;
    position?: PositionProto;
    assumedInflationRate?: string;
  } = {}
) {
  return priceSecurity(
    await buildTipsSecurity(inputs, apiKey, options.security),
    inputs.price,
    measures,
    apiKey,
    {
      asOf: settlementAsOf(inputs.settlementDate),
      position: options.position,
      sources: { cpi: async () => buildInflationIndexInput(inputs) },
      assumedInflationRate: options.assumedInflationRate,
    }
  );
}

function mapTipsValuationError(error: any): string {
  return mapValuationError(
    error.details ?? error.message ?? "Valuation failed",
    (msg) => {
      if (msg.includes("Invalid Coupon Frequency")) {
        return "This security has an unsupported coupon frequency for TIPS valuation.";
      }
      if (msg.includes("Maturity date must be in the future")) {
        return "This TIPS has already matured and cannot be valued.";
      }
      if (msg.includes("Periods to maturity must be at least 1")) {
        return "This TIPS matures too soon (less than one coupon period remaining).";
      }
      if (
        msg.includes("No security found") ||
        msg.includes("TIPS") ||
        msg.includes("inflation")
      ) {
        return msg;
      }
      return null;
    }
  );
}

/**
 * The reference CPI valuation-service derives from the price service's
 * readings for the settlement date, to show in the Current CPI field before
 * Calculate. Needs the price: valuation-service requires clean_price.
 */
export async function LookupCurrentCpi(
  inputs: TipsCalculatorInputs,
  apiKey?: string
): Promise<{ value?: string; error?: string }> {
  if (!hasCpiReadings(inputs)) return { error: "No CPI-U readings to send." };
  const invalid = validateTipsInputs(inputs);
  if (invalid) return { error: invalid };
  try {
    const response = await priceTipsInputs(
      inputs,
      [MeasureProto.REFERENCE_CPI],
      apiKey
    );
    const entry = response
      .getMeasureResultsList()
      .find((e) => e.getMeasure() === MeasureProto.REFERENCE_CPI);
    const value = fromDecimalProto(entry?.getMeasureDecimalValue());
    return value ? { value } : { error: "No reference CPI was returned." };
  } catch (error: any) {
    return { error: mapTipsValuationError(error) };
  }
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

/** Each requested measure valuation-service returned, and the cashflows. */
export interface TipsMeasuresResult {
  values: Map<number, string | undefined>;
  cashflows: CashflowEntry[];
}

/**
 * One TIPS valuation for exactly `measures`. In CUSIP mode, pass `security`
 * when the caller already holds the SecurityProto, to skip a second lookup.
 * MARKET_VALUE needs `directedQuantity`, the position's face amount.
 * `assumedInflationRate` (percent a year) is sent as
 * TipsInput.assumed_inflation_rate; without it the request is unchanged.
 */
export async function RunTipsMeasures(
  inputs: TipsCalculatorInputs,
  measures: number[],
  apiKey?: string,
  options: {
    security?: SecurityProto;
    directedQuantity?: string;
    assumedInflationRate?: string;
  } = {}
): Promise<TipsMeasuresResult | { error: string }> {
  const invalid = validateTipsInputs(inputs);
  if (invalid) return { error: invalid };

  try {
    const response = await priceTipsInputs(inputs, measures, apiKey, {
      security: options.security,
      position: options.directedQuantity
        ? directedQuantityInput(options.directedQuantity)
        : undefined,
      assumedInflationRate: options.assumedInflationRate,
    });
    const values = new Map<number, string | undefined>();
    response.getMeasureResultsList().forEach((entry) => {
      values.set(
        entry.getMeasure(),
        fromDecimalProto(entry.getMeasureDecimalValue())
      );
    });
    return { values, cashflows: parseCashflows(response) };
  } catch (error: any) {
    return { error: mapTipsValuationError(error) };
  }
}

