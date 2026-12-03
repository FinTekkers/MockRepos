/**
 * US-298: /free/tips's live figures for one TIPS, TII 1⅞ 01/15/36.
 *
 * The caller passes the server-held homepage key (FT_HOMEPAGE_API_KEY),
 * never a visitor's. Lives under src/lib/server/ so SvelteKit refuses any
 * client import of it. Four sources, each its own section:
 * - security: the ledger security master, by CUSIP;
 * - price: the latest FedInvest real clean price within 7 days (the only
 *   loader of US Treasury prices into price-service is FedInvest's);
 * - CPI-U: months m-3 and m-2 of the price date's month;
 * - valuation: valuation-service at the price date, for the position of the
 *   security's face. Never CLEAN_PRICE: the price is an input (VS-138).
 *   ACCRUED_INTEREST comes from a second call (US-311); without it, only
 *   the accrued and full values are unavailable.
 * - projected cashflows (US-328): a third call for PRESENT_VALUE_CASHFLOWS
 *   alone, at CPI-U's change over the 12 months to its latest month as
 *   TipsInput.assumed_inflation_rate. Without that change no call is made:
 *   there is never a default rate.
 * A failed source makes its section, and the sections that need it,
 * unavailable. Nothing here throws, and nothing falls back to the mock.
 *
 * Only display formatting happens here: every measure is valuation-service's.
 *
 * MockRepos: verbatim apart from the imports (ledger-models loads through
 * "$ledger", shared/ledger.ts) and `p.getMid()` → `p.getPrice()` (PriceProto
 * field 10 is `mid` in ui-service's ledger-models 1.1.64, `price` in the
 * 1.1.77 pinned here). The services are the mock's: see ../grpc-auth.ts.
 */
import Decimal from "decimal.js";
import {
  CouponFrequencyProto,
  FieldProto,
  type Identifier,
  IdentifierTypeProto,
  IndexTypeProto,
  type LocalDateProto,
  MeasureProto,
  PositionFilter,
  ProductTypeProto,
  type SecurityProto,
  UUID,
} from "$ledger";
import {
  fetchCpiReadings,
  fetchLatestCpiChange,
  monthLabel,
  type CpiChange,
  type CpiReading,
} from "$lib/cpi";
import { fromDecimalProto } from "$lib/decimal";
import { FetchSecurityProtoByCusip } from "$lib/security";
import {
  asOfMillis,
  createPriceSearch,
  readAllPrices,
} from "$lib/server/closes";
import { RunTipsMeasures, type CashflowEntry } from "$lib/valuation";
import {
  UNAVAILABLE,
  assumptionLine,
  projectionNoYearAgo,
  treasuryIndexNote,
  type Section,
  type TipsCpiView,
  type TipsPageData,
  type TipsPriceView,
  type TipsProjectionRowView,
  type TipsProjectionView,
  type TipsSecurityView,
  type TipsValuationView,
} from "$lib/free/tips";


export const FREE_TIPS_CUSIP = "91282CPU9";

/** The measures /free/tips shows, plus the cashflows for the next coupon. */
export const FREE_TIPS_MEASURES = [
  MeasureProto.REFERENCE_CPI,
  MeasureProto.INDEX_RATIO,
  MeasureProto.INFLATION_ADJUSTED_PRINCIPAL,
  MeasureProto.MARKET_VALUE,
  MeasureProto.YIELD_TO_MATURITY,
  MeasureProto.PRESENT_VALUE_CASHFLOWS,
];

/** US-311: the accrual measure, asked for in its own valuation call. */
export const FREE_TIPS_ACCRUAL_MEASURES = [MeasureProto.ACCRUED_INTEREST];

/** US-328: the projected cashflows, asked for in their own call. */
export const FREE_TIPS_PROJECTION_MEASURES = [
  MeasureProto.PRESENT_VALUE_CASHFLOWS,
];

/** The calculator's labelled inflation assumption, in percent. */
export const ASSUMED_INFLATION_PCT = "2.30";

/** The price lookback: the latest price at most this many days old. */
export const PRICE_LOOKBACK_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const FREQUENCY_LABELS: Partial<Record<CouponFrequencyProto, string>> = {
  [CouponFrequencyProto.ANNUALLY]: "Annual",
  [CouponFrequencyProto.SEMIANNUALLY]: "Semiannual",
  [CouponFrequencyProto.QUARTERLY]: "Quarterly",
  [CouponFrequencyProto.MONTHLY]: "Monthly",
};

const PERIODS_PER_YEAR: Partial<Record<CouponFrequencyProto, number>> = {
  [CouponFrequencyProto.ANNUALLY]: 1,
  [CouponFrequencyProto.SEMIANNUALLY]: 2,
  [CouponFrequencyProto.QUARTERLY]: 4,
  [CouponFrequencyProto.MONTHLY]: 12,
};

function unavailable<T>(message: string): Section<T> {
  return { ok: false, message };
}

function enumName(values: object, value: number): string | undefined {
  return Object.entries(values).find(([, v]) => v === value)?.[0];
}

/** "1234.5" → "$1,234.50"; with `whole`, "1000" → "$1,000". */
function dollars(value: string, whole = false): string {
  const d = new Decimal(value);
  const fixed = d.abs().toFixed(whole && d.isInteger() ? 0 : 2);
  const [int, frac] = fixed.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${d.isNegative() ? "−" : ""}$${grouped}${frac ? `.${frac}` : ""}`;
}

/**
 * Clean + accrued in dollars, each rounded to cents first as dollars() rounds
 * it (Decimal's default, ROUND_HALF_UP), so the three figures shown add up:
 * "969.355" + "5.985" → "$975.35" (969.36 + 5.99), not the raw sum's
 * "$975.34".
 */
function fullValue(clean: string, accrued: string): string {
  return sumCents([clean, accrued]);
}

/** The values summed after rounding each to cents, in dollars: display
 * arithmetic, so the figures shown add up to the total shown. */
function sumCents(values: string[]): string {
  const total = values.reduce(
    (sum, value) => sum.plus(new Decimal(value).toDecimalPlaces(2)),
    new Decimal(0)
  );
  return dollars(total.toString());
}

type Ymd = { year: number; month: number; day: number };

function isoDate({ year, month, day }: Ymd): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(
    2,
    "0"
  )}`;
}

function longDate({ year, month, day }: Ymd): string {
  return `${MONTH_NAMES[month - 1]} ${day}, ${year}`;
}

/** "Apr 15, 2027". */
function shortDate({ year, month, day }: Ymd): string {
  return `${MONTH_NAMES[month - 1].slice(0, 3)} ${day}, ${year}`;
}

function ymdOf(proto: LocalDateProto | undefined): Ymd | null {
  if (!proto || !proto.getYear()) return null;
  return {
    year: proto.getYear(),
    month: proto.getMonth(),
    day: proto.getDay(),
  };
}

function ymdFromIso(iso: string): Ymd {
  const [year, month, day] = iso.split("-").map((part) => Number(part));
  return { year, month, day };
}

/**
 * The CPI-U months behind a date's reference CPI: months m-3 and m-2 of its
 * month, e.g. "2026-11-06" → "August–September 2026", "2026-03-01" →
 * "December 2025–January 2026".
 */
export function referenceCpiMonths(iso: string): string {
  const { year, month } = ymdFromIso(iso);
  const [first, second] = [3, 2].map((lag) => {
    const index = year * 12 + month - 1 - lag;
    return { year: Math.floor(index / 12), name: MONTH_NAMES[index % 12] };
  });
  return first.year === second.year
    ? `${first.name}–${second.name} ${second.year}`
    : `${first.name} ${first.year}–${second.name} ${second.year}`;
}

/** "Jan 15 / Jul 15": the coupon dates in a year, from the maturity date. */
function payDates(maturity: Ymd, perYear: number | undefined): string {
  const step = perYear ? 12 / perYear : 12;
  const months = Array.from(
    { length: 12 / step },
    (_, i) => ((maturity.month - 1 + i * step) % 12) + 1
  ).sort((a, b) => a - b);
  return months
    .map((m) => `${MONTH_NAMES[m - 1].slice(0, 3)} ${maturity.day}`)
    .join(" / ");
}

/** The security panel's fields, or null when the proto lacks one. */
export function securityView(proto: SecurityProto): TipsSecurityView | null {
  const bond = proto.getBondDetails();
  const tips = proto.getTipsExtension();
  const dated = ymdOf(bond?.getDatedDate());
  const maturity = ymdOf(bond?.getMaturityDate());
  const couponRate = fromDecimalProto(bond?.getCouponRate());
  const faceValue = fromDecimalProto(bond?.getFaceValue());
  const baseCpi = fromDecimalProto(tips?.getBaseCpi());
  if (
    !bond ||
    !tips ||
    !dated ||
    !maturity ||
    !couponRate ||
    !faceValue ||
    !baseCpi
  ) {
    return null;
  }
  const frequency = bond.getCouponFrequency();
  const indexType = tips.getInflationIndexType();
  const cusip =
    proto
      .getIdentifiersList()
      .find((id) => id.getIdentifierType() === IdentifierTypeProto.CUSIP)
      ?.getIdentifierValue() || FREE_TIPS_CUSIP;
  return {
    cusip,
    description: proto.getDescription() || FREE_TIPS_CUSIP,
    issuer: proto.getIssuerName(),
    product:
      enumName(ProductTypeProto, proto.getProductType()) ?? "Unknown product",
    couponRate,
    frequency: FREQUENCY_LABELS[frequency] ?? "Unknown frequency",
    payDates: payDates(maturity, PERIODS_PER_YEAR[frequency]),
    datedDate: isoDate(dated),
    datedDateLong: longDate(dated),
    datedReferenceCpiMonths: referenceCpiMonths(isoDate(dated)),
    maturityDate: isoDate(maturity),
    maturityDateLong: longDate(maturity),
    index:
      indexType === IndexTypeProto.CPI_U
        ? "CPI-U NSA"
        : enumName(IndexTypeProto, indexType) ?? "Unknown index",
    baseCpi,
    faceValue,
    faceDisplay: dollars(faceValue, true),
  };
}

/**
 * Every stored price for the security, oldest first, through closes.ts's
 * chunked reader (US-350): never only the service's default 1,000 rows. A
 * read cut short throws PriceHistoryIncompleteError, never a partial list.
 * `value` reads as the PriceService wrapper's getPrice().toString() did.
 */
export async function fetchRealCleanPrices(
  securityUuid: string,
  apiKey: string,
  now: Date
): Promise<{ value: string; date: string; at: number }[]> {
  const filter = new PositionFilter();
  // Same cast as /data/prices: the wrapper's addObjectFilter declares only
  // Identifier, but the runtime accepts a UUID for SECURITY_ID.
  filter.addObjectFilter(
    FieldProto.SECURITY_ID,
    new UUID(UUID.fromString(securityUuid)) as unknown as Identifier
  );
  const protos = await readAllPrices(
    createPriceSearch(apiKey),
    filter.toProto(),
    now
  );
  return protos
    .map((p) => {
      const value = fromDecimalProto(p.getPrice());
      if (!value) {
        throw new Error("Price search returned a price with no value");
      }
      const at = asOfMillis(p);
      return {
        value: new Decimal(value).toString(),
        date: new Date(at).toISOString().slice(0, 10),
        at,
      };
    })
    .sort((a, b) => a.at - b.at);
}

/**
 * The latest price for the security whose UTC date is at most 7 days
 * before `today` (inclusive) and not after it, or null, picked from every
 * stored price. A truncated read rejects.
 */
export async function fetchLatestRealCleanPrice(
  securityUuid: string,
  apiKey: string,
  today: Date
): Promise<{ value: string; date: string } | null> {
  const prices = await fetchRealCleanPrices(securityUuid, apiKey, new Date());

  const end = isoDate({
    year: today.getUTCFullYear(),
    month: today.getUTCMonth() + 1,
    day: today.getUTCDate(),
  });
  const start = new Date(Date.parse(end) - PRICE_LOOKBACK_DAYS * DAY_MS)
    .toISOString()
    .slice(0, 10);

  let latest: { value: string; date: string; at: number } | null = null;
  for (const price of prices) {
    if (price.date < start || price.date > end) continue;
    if (!latest || price.at > latest.at) latest = price;
  }
  return latest && { value: latest.value, date: latest.date };
}

function priceView(price: { value: string; date: string }): TipsPriceView {
  const ymd = ymdFromIso(price.date);
  return {
    value: price.value,
    date: price.date,
    dateLong: longDate(ymd),
    monthYear: `${MONTH_NAMES[ymd.month - 1]} ${ymd.year}`,
    monthName: MONTH_NAMES[ymd.month - 1],
    nextMonthName: MONTH_NAMES[ymd.month % 12],
    referenceCpiMonths: referenceCpiMonths(price.date),
  };
}

function cpiView(readings: CpiReading[]): TipsCpiView {
  const [first, second] = readings.map((r) => ({
    label: r.label,
    monthName: MONTH_NAMES[r.month - 1],
    value: r.value,
  }));
  return {
    readings: [first, second],
    months: `${first.label} and ${monthLabel(readings[1])}`,
  };
}

/**
 * valuation-service's ACCRUED_INTEREST for the position of the security's
 * face at the price date, as it returns it, or null when the call fails or
 * the measure is missing. Never throws. The value is never adjusted here.
 */
export async function loadAccruedInterest(
  proto: SecurityProto,
  security: TipsSecurityView,
  price: Pick<TipsPriceView, "value" | "date">,
  cpiReadings: CpiReading[],
  apiKey: string
): Promise<string | null> {
  try {
    const run = await RunTipsMeasures(
      {
        mode: "cusip",
        cusip: security.cusip,
        price: price.value,
        cpiReadings,
        settlementDate: price.date,
      },
      FREE_TIPS_ACCRUAL_MEASURES,
      apiKey,
      { security: proto, directedQuantity: security.faceValue }
    );
    if ("error" in run) {
      console.log("Could not get the free TIPS accrued interest", run.error);
      return null;
    }
    const accrued = run.values.get(MeasureProto.ACCRUED_INTEREST);
    if (!accrued || !new Decimal(accrued).isFinite()) {
      console.log("The free TIPS valuation has no ACCRUED_INTEREST");
      return null;
    }
    return accrued;
  } catch (error) {
    console.log(
      "Could not get the free TIPS accrued interest",
      (error as Error)?.message
    );
    return null;
  }
}

async function loadValuation(
  proto: SecurityProto,
  security: TipsSecurityView,
  price: TipsPriceView,
  cpiReadings: CpiReading[],
  apiKey: string
): Promise<Section<TipsValuationView>> {
  // Accrued interest is its own call, not one more measure in the main one:
  // a failed or missing accrual must leave the clean value and the other
  // figures showing.
  const [run, accrued] = await Promise.all([
    RunTipsMeasures(
      {
        mode: "cusip",
        cusip: security.cusip,
        price: price.value,
        cpiReadings,
        settlementDate: price.date,
      },
      FREE_TIPS_MEASURES,
      apiKey,
      { security: proto, directedQuantity: security.faceValue }
    ),
    loadAccruedInterest(proto, security, price, cpiReadings, apiKey),
  ]);
  if ("error" in run) {
    console.log("Could not value the free TIPS", run.error);
    return unavailable(UNAVAILABLE.valuation);
  }
  const measure = (m: number) => run.values.get(m) || null;
  const referenceCpi = measure(MeasureProto.REFERENCE_CPI);
  const indexRatio = measure(MeasureProto.INDEX_RATIO);
  const adjusted = measure(MeasureProto.INFLATION_ADJUSTED_PRINCIPAL);
  const marketValue = measure(MeasureProto.MARKET_VALUE);
  const ytm = measure(MeasureProto.YIELD_TO_MATURITY);
  if (!referenceCpi || !indexRatio || !adjusted || !marketValue || !ytm) {
    return unavailable(UNAVAILABLE.valuation);
  }
  const moved = new Decimal(indexRatio).minus(1).times(100);
  const first = [...run.cashflows].sort((a, b) =>
    a.date.localeCompare(b.date)
  )[0];
  return {
    ok: true,
    data: {
      referenceCpi: new Decimal(referenceCpi).toFixed(5),
      indexRatio: new Decimal(indexRatio).toFixed(5),
      inflationVerb: moved.isNegative() ? "fell" : "rose",
      inflationPct: `${moved.abs().toFixed(2)}%`,
      adjustedPrincipal: dollars(adjusted),
      marketValue: dollars(marketValue),
      accruedInterest: accrued === null ? null : dollars(accrued),
      fullValue: accrued === null ? null : fullValue(marketValue, accrued),
      realYield: new Decimal(ytm).times(100).toFixed(3),
      nextCoupon: first ? dollars(first.fvAmount) : null,
      nextCouponDate: first ? longDate(ymdFromIso(first.date)) : null,
    },
  };
}

/** A coupon row has coupon_rate set; the principal row has it unset. */
function isCoupon(row: CashflowEntry): boolean {
  return !!row.couponRate;
}

/** A cashflow row as valuation-service returned it, formatted only. */
function projectionRow(row: CashflowEntry): TipsProjectionRowView {
  const total = dollars(row.fvAmount);
  return {
    date: shortDate(ymdFromIso(row.date)),
    indexRatio: row.indexRatio ? new Decimal(row.indexRatio).toFixed(5) : null,
    coupon: isCoupon(row) ? total : null,
    principal: isCoupon(row) ? null : total,
    total,
  };
}

/**
 * US-328: valuation-service's PRESENT_VALUE_CASHFLOWS at `change`, CPI-U's
 * latest 12-month change, sent as TipsInput.assumed_inflation_rate. Without
 * a change no call is made. Never throws: a failure leaves the rest of the
 * page showing.
 */
export async function loadProjection(
  proto: SecurityProto,
  security: TipsSecurityView,
  price: Pick<TipsPriceView, "value" | "date">,
  cpiReadings: CpiReading[],
  change: CpiChange,
  apiKey: string
): Promise<Section<TipsProjectionView>> {
  if (!change.ok) {
    return unavailable(
      change.reason === "no-year-ago"
        ? projectionNoYearAgo(change.missingMonth)
        : UNAVAILABLE.projection
    );
  }
  try {
    const run = await RunTipsMeasures(
      {
        mode: "cusip",
        cusip: security.cusip,
        price: price.value,
        cpiReadings,
        settlementDate: price.date,
      },
      FREE_TIPS_PROJECTION_MEASURES,
      apiKey,
      {
        security: proto,
        directedQuantity: security.faceValue,
        assumedInflationRate: change.rate,
      }
    );
    if ("error" in run) {
      console.log("Could not project the free TIPS cashflows", run.error);
      return unavailable(UNAVAILABLE.projection);
    }
    if (run.cashflows.length === 0) {
      return unavailable(UNAVAILABLE.projectionNoCashflows);
    }
    // By date; on the maturity date the final coupon, then the principal.
    const sorted = [...run.cashflows].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        Number(isCoupon(b)) - Number(isCoupon(a))
    );
    return {
      ok: true,
      data: {
        rows: sorted.map(projectionRow),
        totalReceived: sumCents(sorted.map((row) => row.fvAmount)),
        assumption: assumptionLine(change.pct, change.month),
        treasuryNote: change.treasuryIndex
          ? treasuryIndexNote(
              change.treasuryIndex.month,
              change.treasuryIndex.value
            )
          : null,
      },
    };
  } catch (error) {
    console.log(
      "Could not project the free TIPS cashflows",
      (error as Error)?.message
    );
    return unavailable(UNAVAILABLE.projection);
  }
}

/** Actual/365 years from the price date to maturity, to 2 decimals. */
function yearsToMaturity(priceDate: string, maturityDate: string): string {
  const days = (Date.parse(maturityDate) - Date.parse(priceDate)) / DAY_MS;
  return new Decimal(days).dividedBy(365).toFixed(2);
}

/** Every section of /free/tips. `apiKey` undefined: all unavailable, and no
 * call is made (the broker rejects keyless calls). */
export async function fetchFreeTips(
  apiKey: string | undefined,
  today: Date
): Promise<TipsPageData> {
  const data: TipsPageData = {
    cusip: FREE_TIPS_CUSIP,
    asOf: { priceDate: null, cpiMonths: null },
    security: unavailable(UNAVAILABLE.security),
    price: unavailable(UNAVAILABLE.price),
    cpi: unavailable(UNAVAILABLE.cpi),
    valuation: unavailable(UNAVAILABLE.valuation),
    projection: unavailable(UNAVAILABLE.projection),
    calculator: { years: null, inflation: ASSUMED_INFLATION_PCT },
  };
  if (!apiKey) return data;

  let proto: SecurityProto;
  let security: TipsSecurityView | null;
  try {
    proto = await FetchSecurityProtoByCusip(FREE_TIPS_CUSIP, apiKey);
    security = securityView(proto);
  } catch (error) {
    // The message only: the error object can carry request metadata.
    console.log("Could not fetch the free TIPS", (error as Error)?.message);
    return data;
  }
  if (!security) return data;
  data.security = { ok: true, data: security };

  let price: TipsPriceView | null = null;
  try {
    const uuid = UUID.fromUUIDProto(proto.getUuid())?.toString();
    const latest = uuid
      ? await fetchLatestRealCleanPrice(uuid, apiKey, today)
      : null;
    price = latest && priceView(latest);
  } catch (error) {
    console.log("Could not fetch the TIPS price", (error as Error)?.message);
  }
  if (!price) return data;
  data.price = { ok: true, data: price };
  data.asOf.priceDate = price.date;
  data.calculator.years = yearsToMaturity(price.date, security.maturityDate);

  // Neither throws: a failed lookup reads as no readings, or no change.
  const [{ readings }, change] = await Promise.all([
    fetchCpiReadings(price.date, apiKey),
    fetchLatestCpiChange(apiKey),
  ]);
  if (!readings || readings.length !== 2) return data;
  const cpi = cpiView(readings);
  data.cpi = { ok: true, data: cpi };
  data.asOf.cpiMonths = cpi.months;

  const [valuation, projection] = await Promise.all([
    loadValuation(proto, security, price, readings, apiKey).catch((error) => {
      console.log("Could not value the free TIPS", (error as Error)?.message);
      return data.valuation;
    }),
    loadProjection(proto, security, price, readings, change, apiKey),
  ]);
  data.valuation = valuation;
  data.projection = projection;
  return data;
}
