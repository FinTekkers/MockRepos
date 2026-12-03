/**
 * US-307: /free/soma's and /free's live figures: the Fed's SOMA Treasury
 * holdings from the FinTekkers ledger, for one H.4.1 week.
 *
 * The caller passes the server-held homepage key (FT_HOMEPAGE_API_KEY),
 * never a visitor's. Lives under src/lib/server/ so SvelteKit refuses any
 * client import of it. One position search per week, through the broker:
 * DIRECTED_QUANTITY and the ledger's INFLATION_COMPENSATION (LS-206), by
 * IDENTIFIER, PRODUCT_TYPE and MATURITY_DATE, for trades on or before the
 * week. US-309: its rows feed Positions by CUSIP as well as the totals. A
 * second search for the year-ago week, by PRODUCT_TYPE and MATURITY_DATE
 * only, feeds the table's prior column only.
 *
 * Totals, shares and the six H.4.1 Table 2 buckets are summed here, from
 * MATURITY_DATE relative to the week. Inflation compensation is the
 * ledger's figure as returned; nothing here recomputes it. Rows of any
 * product type outside the Treasury scope are dropped. A failed or empty
 * search makes every section unavailable; a row Positions by CUSIP can't
 * show makes that section alone unavailable. Nothing here throws, and
 * nothing falls back to a mock.
 *
 * US-317: Holdings over time is a third search, for every week at once:
 * SOMA's trades by TRADE_DATE, TRANSACTION_TYPE and PRODUCT_TYPE, with
 * DIRECTED_QUANTITY only. The cash legs (WITHDRAWAL and DEPOSIT) are
 * dropped, the rest summed cumulatively by date, and each H.4.1 Wednesday
 * read off; MATURATION rows are negative, so matured bonds net out. The
 * page renders without waiting for it: it is streamed, capped at
 * SOMA_HISTORY_TIMEOUT_MS, and a failure makes that section alone
 * unavailable.
 *
 * US-365: Maturity mix over time is a fourth search, streamed the same
 * way and started once the third has settled (side by side, they slowed
 * it): SOMA's trades by TRADE_DATE, PRODUCT_TYPE and MATURITY_DATE
 * (soma-mix.ts does the maths). Holdings over time keeps its own search
 * unchanged. Both whole-history results are
 * cached in this process, keyed by the latest SOMA trade date
 * (soma-cache.ts), so a page view normally makes neither search.
 *
 * MockRepos: ui-service's src/lib/server/free-soma.ts. Changes:
 * - the API key is gone: every function lost its `apiKey` parameter, and
 *   the "no key: unavailable, no call" branches went with it;
 *   searchPositions ($lib/positions) dials the mock gRPC server;
 * - @fintekkers/ledger-models comes through shared/ledger.ts, not deep
 *   package imports.
 * The searches, the maths and the caching are unchanged.
 */
import Decimal from "decimal.js";
import {
  FieldProto,
  IdentifierTypeProto,
  MeasureProto,
  Position,
  PositionFilter,
  PositionFilterOperator,
  PositionTypeProto,
  PositionViewProto,
  ProductTypeProto,
  QueryPositionRequest,
  TransactionTypeProto,
  ZonedDateTime,
  type FieldMapEntryT as FieldMapEntry,
  type IdentifierProtoT as IdentifierProto,
  type LocalDateProtoT as LocalDateProto,
  type PositionT,
  type QueryPositionRequestT,
} from "../../../../shared/ledger";
import { fromDecimalProto } from "$lib/decimal";
import { formatOneDecimal } from "$lib/free/format";
import { searchPositions } from "$lib/positions";
import { createWeekCache, type Computed } from "./soma-cache";
import {
  somaMixView,
  somaMixWeeks,
  type SomaMixRow,
  type SomaMixWeeks,
} from "./soma-mix";
import {
  SOMA_BUCKET_LABELS,
  SOMA_STACKS,
  SOMA_TOTAL_LABEL,
  somaUnavailable,
  somaWeek,
  weekLabel,
  type Section,
  type SomaFinding,
  type SomaHistoryPoint,
  type SomaHistoryView,
  type SomaMaturityView,
  type SomaMixView,
  type SomaPageData,
  type SomaPageWithHistory,
  type SomaPosition,
  type SomaPositionsView,
  type SomaSnapshotView,
  type SomaStack,
  type SomaTableRow,
} from "$lib/free/soma";

/** The ledger portfolio, as src/lib/treasury_positions.ts names it. */
export const SOMA_PORTFOLIO_NAME = "Federal Reserve SOMA Holdings";

/** The year-ago week's grouping: its rows feed totals only. */
export const SOMA_FIELDS = [FieldProto.PRODUCT_TYPE, FieldProto.MATURITY_DATE];
/** The week's grouping: one row per CUSIP, for Positions by CUSIP and the
 * totals alike. */
export const SOMA_POSITION_FIELDS = [
  FieldProto.IDENTIFIER,
  FieldProto.PRODUCT_TYPE,
  FieldProto.MATURITY_DATE,
];
export const SOMA_MEASURES = [
  MeasureProto.DIRECTED_QUANTITY,
  MeasureProto.INFLATION_COMPENSATION,
];

/** US-317: Holdings over time's grouping, every SOMA trade date at once. */
export const SOMA_HISTORY_FIELDS = [
  FieldProto.TRADE_DATE,
  FieldProto.TRANSACTION_TYPE,
  FieldProto.PRODUCT_TYPE,
];
export const SOMA_HISTORY_MEASURES = [MeasureProto.DIRECTED_QUANTITY];

/** US-365: Maturity mix over time's grouping, every SOMA trade date at
 * once. No TRANSACTION_TYPE: the cash legs are CURRENCY rows, dropped with
 * the other non-Treasury types, and the grouping is about a third faster
 * without it. */
export const SOMA_MIX_FIELDS = [
  FieldProto.TRADE_DATE,
  FieldProto.PRODUCT_TYPE,
  FieldProto.MATURITY_DATE,
];
export const SOMA_MIX_MEASURES = [MeasureProto.DIRECTED_QUANTITY];

/** US-365: the caches' check for a newer week: SOMA's trade dates up to
 * the latest week. (The ledger ignores a TRADE_DATE MORE_THAN_OR_EQUALS
 * filter, so the probe can't ask for only the dates after a week.) */
export const SOMA_PROBE_FIELDS = [FieldProto.TRADE_DATE];

/** How long the page's Holdings over time waits for its search; Maturity
 * mix over time and the caches' probe wait as long. */
export const SOMA_HISTORY_TIMEOUT_MS = 10_000;

/** A trade's cash leg, on the USD security: the opposite sign of its BUY
 * or SELL, so counting it would cancel the holdings. */
const CASH_LEGS = new Set(["WITHDRAWAL", "DEPOSIT"]);

/** The year-ago week: 52 weeks back, so also a Wednesday. */
export const PRIOR_WEEK_DAYS = 364;

const DAY_MS = 24 * 60 * 60 * 1000;

type TypeClass = "bills" | "nominal" | "tips";

/** The Treasury product types SOMA's figures cover: the snapshot table's
 * row, Positions by CUSIP's Type column and Holdings over time's stack
 * (US-317), from one table so the sections can't drift. */
const TREASURY_TYPES = new Map<
  string,
  { kind: TypeClass; label: string; stack: SomaStack }
>([
  ["TBILL", { kind: "bills", label: "Bill", stack: "bills" }],
  ["TREASURY_NOTE", { kind: "nominal", label: "Note", stack: "notesBonds" }],
  ["TREASURY_BOND", { kind: "nominal", label: "Bond", stack: "notesBonds" }],
  ["TREASURY_FRN", { kind: "nominal", label: "FRN", stack: "frns" }],
  ["STRIPS", { kind: "nominal", label: "STRIPS", stack: "notesBonds" }],
  ["TIPS", { kind: "tips", label: "TIPS", stack: "tips" }],
]);

const COLORS = { nominal: "#5B8DEF", bills: "#B9D0FA", tips: "#2F5BB7" };

/** One grouped position row, as the ledger returns it. Decimals are
 * strings; an absent measure or field is null. */
export interface SomaRow {
  /** The IDENTIFIER's value when its type is CUSIP; null when the row has
   * none, or another identifier type. */
  cusip: string | null;
  productType: string;
  /** ISO date. */
  maturityDate: string | null;
  /** Dollars of face. */
  directedQuantity: string | null;
  /** Dollars; the ledger sends it for TIPS only. */
  inflationCompensation: string | null;
}

function isoDate(proto: LocalDateProto): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${proto.getYear()}-${pad(proto.getMonth())}-${pad(proto.getDay())}`;
}

/** ISO date `years` calendar years after `iso`. */
function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y + years, m - 1, d)).toISOString().slice(0, 10);
}

function minusDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) - days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The H.4.1 Table 2 bucket (index into SOMA_BUCKET_LABELS) of a security
 * maturing on `maturity`, as of `asOf`: within 15 days, 16 to 90 days, 91
 * days to 1 year, over 1 to 5 years, over 5 to 10 years, over 10 years.
 * A maturity before the week counts as within 15 days.
 */
export function bucketOf(
  maturity: string,
  asOf: string
): 0 | 1 | 2 | 3 | 4 | 5 {
  const days = (Date.parse(maturity) - Date.parse(asOf)) / DAY_MS;
  if (days <= 15) return 0;
  if (days <= 90) return 1;
  if (maturity <= addYears(asOf, 1)) return 2;
  if (maturity <= addYears(asOf, 5)) return 3;
  if (maturity <= addYears(asOf, 10)) return 4;
  return 5;
}

interface Totals {
  bills: Decimal;
  nominal: Decimal;
  tipsPrincipal: Decimal;
  inflationCompensation: Decimal;
  total: Decimal;
  buckets: Decimal[];
  /** US-327: each bucket by Holdings over time stack, TIPS with inflation
   * compensation; one per bucket, summing to it exactly. */
  bucketStacks: Record<SomaStack, Decimal>[];
}

/**
 * US-321: true only when the row's DIRECTED_QUANTITY is present and exactly
 * zero: a holding matured or sold before the week. A missing quantity is
 * not zero, so it still fails the checks after this one.
 */
function isZeroPar(row: SomaRow): boolean {
  return !!row.directedQuantity && new Decimal(row.directedQuantity).isZero();
}

/**
 * The week's Treasury totals and buckets, or null when the rows can't give
 * them: no Treasury row, a row with no quantity or maturity, or a TIPS row
 * with no INFLATION_COMPENSATION (absent is not zero). Zero-par rows
 * (matured or sold) are skipped first, whatever else they lack.
 */
export function somaTotals(rows: SomaRow[], asOf: string): Totals | null {
  const zero = new Decimal(0);
  const t: Totals = {
    bills: zero,
    nominal: zero,
    tipsPrincipal: zero,
    inflationCompensation: zero,
    total: zero,
    buckets: SOMA_BUCKET_LABELS.map(() => zero),
    bucketStacks: SOMA_BUCKET_LABELS.map(() => zeroStacks()),
  };
  const dropped = new Map<string, number>();
  let treasuryRows = 0;
  for (const row of rows) {
    const type = TREASURY_TYPES.get(row.productType);
    if (!type) {
      dropped.set(row.productType, (dropped.get(row.productType) ?? 0) + 1);
      continue;
    }
    if (isZeroPar(row)) continue;
    if (!row.directedQuantity || !row.maturityDate) return null;
    const face = new Decimal(row.directedQuantity);
    let value = face;
    const { kind } = type;
    if (kind === "tips") {
      if (!row.inflationCompensation) return null;
      const ic = new Decimal(row.inflationCompensation);
      t.tipsPrincipal = t.tipsPrincipal.plus(face);
      t.inflationCompensation = t.inflationCompensation.plus(ic);
      value = face.plus(ic);
    } else {
      t[kind] = t[kind].plus(face);
    }
    treasuryRows++;
    t.total = t.total.plus(value);
    const bucket = bucketOf(row.maturityDate, asOf);
    t.buckets[bucket] = t.buckets[bucket].plus(value);
    const stacks = t.bucketStacks[bucket];
    stacks[type.stack] = stacks[type.stack].plus(value);
  }
  if (dropped.size > 0) {
    console.log(
      "SOMA rows outside the Treasury scope dropped",
      Object.fromEntries(dropped)
    );
  }
  return treasuryRows > 0 && !t.total.isZero() ? t : null;
}

const billions = (d: Decimal) => Number(d.dividedBy(1e9).toFixed(1));
const millions = (d: Decimal) => Number(d.dividedBy(1e6).toFixed(3));
const pct = (part: Decimal, whole: Decimal) =>
  Number(part.dividedBy(whole).times(100).toFixed(1));

/** 4570552e6 → "$4.57T"; 386566e6 → "$386.6B". */
function amount(d: Decimal): string {
  return d.abs().greaterThanOrEqualTo(1e12)
    ? `$${d.dividedBy(1e12).toFixed(2)}T`
    : `$${formatOneDecimal(billions(d))}B`;
}

/** 373.1e9 → "+$373.1B", −30.2e9 → "−$30.2B" (U+2212). */
function signedBillions(d: Decimal): string {
  return `${d.isNegative() ? "−" : "+"}$${formatOneDecimal(
    billions(d.abs())
  )}B`;
}

function row(
  label: string,
  current: Decimal,
  prior: Decimal | null
): SomaTableRow {
  return {
    label,
    current: billions(current),
    prior: prior && billions(prior),
    change: prior && billions(current.minus(prior)),
  };
}

function snapshotView(
  t: Totals,
  p: Totals | null,
  asOf: string,
  priorAsOf: string
): SomaSnapshotView {
  const tips = t.tipsPrincipal.plus(t.inflationCompensation);
  return {
    total: amount(t.total),
    change: p && `${signedBillions(t.total.minus(p.total))} vs a year ago`,
    composition: [
      {
        label: "Notes & bonds",
        spoken: "notes and bonds",
        pct: pct(t.nominal, t.total),
        color: COLORS.nominal,
      },
      {
        label: "Bills",
        spoken: "bills",
        pct: pct(t.bills, t.total),
        color: COLORS.bills,
      },
      {
        label: "TIPS incl. inflation comp.",
        spoken: "TIPS including inflation compensation",
        pct: pct(tips, t.total),
        color: COLORS.tips,
      },
    ],
    columns: [weekLabel(asOf), p && weekLabel(priorAsOf)],
    rows: [
      row("Treasury bills", t.bills, p && p.bills),
      row("Notes & bonds, nominal", t.nominal, p && p.nominal),
      row("TIPS principal", t.tipsPrincipal, p && p.tipsPrincipal),
      row(
        "Inflation compensation",
        t.inflationCompensation,
        p && p.inflationCompensation
      ),
    ],
    totalRow: row(SOMA_TOTAL_LABEL, t.total, p && p.total),
  };
}

function findingCards(t: Totals, p: Totals | null): SomaFinding[] {
  const cards: SomaFinding[] = [];
  if (p) {
    const change = t.total.minus(p.total);
    cards.push({
      figure: signedBillions(change),
      title: change.isNegative()
        ? "The portfolio is shrinking"
        : "The portfolio is growing again",
      body: `Total Treasury holdings ${
        change.isNegative() ? "fell" : "rose"
      } from ${amount(p.total)} to ${amount(t.total)} year over year.`,
    });
    if (p.bills.greaterThan(0)) {
      cards.push({
        figure: `${t.bills.dividedBy(p.bills).toFixed(1)}×`,
        title: "Bills compared with a year ago",
        body: `From ${amount(p.bills)} to ${amount(t.bills)}.`,
      });
    }
  }
  if (t.tipsPrincipal.greaterThan(0)) {
    cards.push({
      figure: amount(t.tipsPrincipal.plus(t.inflationCompensation)),
      title: "A large TIPS holder",
      body: `${amount(t.tipsPrincipal)} of TIPS principal plus ${amount(
        t.inflationCompensation
      )} of accrued inflation compensation.`,
      link: { href: "/free/tips", label: "See how TIPS work" },
    });
  }
  return cards;
}

function maturityView(t: Totals): SomaMaturityView {
  const withinYear = t.buckets[0].plus(t.buckets[1]).plus(t.buckets[2]);
  return {
    note: `Treasuries are spread across the curve. About ${amount(
      withinYear
    )}, or ${withinYear
      .dividedBy(t.total)
      .times(100)
      .toFixed(0)}%, matures within a year.`,
    totalM: millions(t.total),
    buckets: t.buckets.map((b, i) => {
      const stacks = t.bucketStacks[i];
      return {
        valueM: millions(b),
        sharePct: pct(b, t.total),
        segments: SOMA_STACKS.filter((s) => !stacks[s].isZero()).map((s) => ({
          stack: s,
          valueM: millions(stacks[s]),
          sharePct: pct(stacks[s], b),
        })),
      };
    }),
  };
}

/**
 * Positions by CUSIP: one row per Treasury CUSIP held (non-zero par), par
 * descending, then CUSIP ascending. Par is DIRECTED_QUANTITY, face only, so
 * the rows sum to the Treasury total less inflation compensation; weight is
 * par over that sum. Zero-par rows (matured or sold) are skipped before any
 * check, even with no CUSIP or maturity, and never count as a repeat of a
 * held CUSIP (US-321). Null, with the reason logged, when a held Treasury
 * row has no CUSIP, maturity or quantity, or a CUSIP comes twice: nothing
 * here fills in or parses a value.
 */
export function somaPositions(rows: SomaRow[]): SomaPositionsView | null {
  const held: { row: SomaRow; type: string; par: Decimal }[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const type = TREASURY_TYPES.get(row.productType)?.label;
    if (!type) continue;
    if (isZeroPar(row)) continue;
    if (!row.cusip || !row.maturityDate || !row.directedQuantity) {
      console.log("SOMA position row unusable for Positions by CUSIP", {
        cusip: row.cusip,
        productType: row.productType,
        maturityDate: row.maturityDate,
        directedQuantity: row.directedQuantity,
      });
      return null;
    }
    const par = new Decimal(row.directedQuantity);
    if (seen.has(row.cusip)) {
      console.log("SOMA position search returned a CUSIP twice", row.cusip);
      return null;
    }
    seen.add(row.cusip);
    held.push({ row, type, par });
  }
  const total = held.reduce((sum, h) => sum.plus(h.par), new Decimal(0));
  if (held.length === 0 || total.isZero()) return null;
  held.sort(
    (a, b) =>
      b.par.comparedTo(a.par) ||
      ((a.row.cusip as string) < (b.row.cusip as string) ? -1 : 1)
  );
  return {
    rows: held.map(
      ({ row, type, par }): SomaPosition => ({
        cusip: row.cusip as string,
        type,
        maturity: row.maturityDate as string,
        par: par.toFixed(),
        parB: Number(par.dividedBy(1e9).toFixed(2)),
        weightPct: Number(par.dividedBy(total).times(100).toFixed(2)),
      })
    ),
  };
}

/**
 * Every section for the week `asOf`, from its rows and, when they loaded,
 * the year-ago week's. Rows that can't give totals make every section
 * unavailable; unusable year-ago rows only blank the prior column, and rows
 * Positions by CUSIP can't show blank that section only.
 */
export function somaRowsToView(
  rows: SomaRow[] | null,
  asOf: string,
  prior: SomaRow[] | null
): Pick<SomaPageData, "snapshot" | "findings" | "maturity" | "positions"> {
  const priorAsOf = minusDays(asOf, PRIOR_WEEK_DAYS);
  const message = somaUnavailable(weekLabel(asOf));
  const t = rows && somaTotals(rows, asOf);
  if (!t) {
    return {
      snapshot: { ok: false, message },
      findings: { ok: false, message },
      maturity: { ok: false, message },
      positions: { ok: false, message },
    };
  }
  const p = prior && somaTotals(prior, priorAsOf);
  const positions = rows && somaPositions(rows);
  return {
    snapshot: { ok: true, data: snapshotView(t, p, asOf, priorAsOf) },
    findings: { ok: true, data: { cards: findingCards(t, p) } },
    maturity: { ok: true, data: maturityView(t) },
    positions: positions
      ? { ok: true, data: positions }
      : { ok: false, message },
  };
}

/** An enum field's name: its string value, else its enum value's name in
 * `names`, else its packed value. */
function enumNameOf(entry: FieldMapEntry, names: object): string {
  if (entry.getStringValue()) return entry.getStringValue();
  if (entry.getEnumValue() > 0) {
    // The generated JS enum has no reverse mapping.
    const value = entry.getEnumValue();
    const name = Object.entries(names).find(([, v]) => v === value);
    return name ? name[0] : String(value);
  }
  return entry.getFieldValuePacked()
    ? Position.unpackField(entry).getValue()
    : "";
}

/** A ledger position as a SomaRow. */
export function somaRowOf(position: PositionT): SomaRow {
  const out: SomaRow = {
    cusip: null,
    productType: "",
    maturityDate: null,
    directedQuantity: null,
    inflationCompensation: null,
  };
  for (const entry of position.getFields()) {
    if (entry.getField() === FieldProto.PRODUCT_TYPE) {
      out.productType = enumNameOf(entry, ProductTypeProto);
    } else if (
      entry.getField() === FieldProto.IDENTIFIER &&
      entry.getFieldValuePacked()
    ) {
      const id: IdentifierProto = Position.unpackField(entry);
      if (id.getIdentifierType() === IdentifierTypeProto.CUSIP) {
        out.cusip = id.getIdentifierValue() || null;
      }
    } else if (
      entry.getField() === FieldProto.MATURITY_DATE &&
      entry.getFieldValuePacked()
    ) {
      out.maturityDate = isoDate(Position.unpackField(entry));
    }
  }
  for (const entry of position.getMeasures()) {
    const value = fromDecimalProto(entry.getMeasureDecimalValue()) || null;
    if (entry.getMeasure() === MeasureProto.DIRECTED_QUANTITY) {
      out.directedQuantity = value;
    } else if (entry.getMeasure() === MeasureProto.INFLATION_COMPENSATION) {
      out.inflationCompensation = value;
    }
  }
  return out;
}

/** One grouped trade row of Holdings over time's search (US-317). */
export interface SomaTradeRow {
  /** ISO date. */
  tradeDate: string | null;
  /** e.g. "BUY", "MATURATION", "WITHDRAWAL". */
  transactionType: string;
  productType: string;
  /** Dollars of face, signed: negative for a SELL or MATURATION. */
  directedQuantity: string | null;
}

/** A ledger position from Holdings over time's search as a SomaTradeRow. */
export function somaTradeRowOf(position: PositionT): SomaTradeRow {
  const out: SomaTradeRow = {
    tradeDate: null,
    transactionType: "",
    productType: "",
    directedQuantity: null,
  };
  for (const entry of position.getFields()) {
    if (entry.getField() === FieldProto.PRODUCT_TYPE) {
      out.productType = enumNameOf(entry, ProductTypeProto);
    } else if (entry.getField() === FieldProto.TRANSACTION_TYPE) {
      out.transactionType = enumNameOf(entry, TransactionTypeProto);
    } else if (
      entry.getField() === FieldProto.TRADE_DATE &&
      entry.getFieldValuePacked()
    ) {
      out.tradeDate = isoDate(Position.unpackField(entry));
    }
  }
  for (const entry of position.getMeasures()) {
    if (entry.getMeasure() === MeasureProto.DIRECTED_QUANTITY) {
      out.directedQuantity =
        fromDecimalProto(entry.getMeasureDecimalValue()) || null;
    }
  }
  return out;
}

/** US-365: Holdings over time's trades summed per trade date and stack, up
 * to the week searched: what the cache holds. `badFrom` is the earliest
 * trade date of a Treasury row with no quantity ("" for one with no trade
 * date): a week on or after it has no series. */
export interface SomaHistoryByDate {
  byDate: Map<string, Record<SomaStack, Decimal>>;
  badFrom: string | null;
}

/**
 * The first half of somaHistory: trades on or before `upTo` summed per date
 * and stack. Cash legs are dropped; other rows outside the Treasury scope
 * are dropped and logged; an unusable Treasury row is logged and marks
 * `badFrom`, never filled in.
 */
export function somaHistoryByDate(
  rows: SomaTradeRow[],
  upTo: string
): SomaHistoryByDate {
  const byDate = new Map<string, Record<SomaStack, Decimal>>();
  const dropped = new Map<string, number>();
  let badFrom: string | null = null;
  for (const row of rows) {
    if (CASH_LEGS.has(row.transactionType)) continue;
    const stack = TREASURY_TYPES.get(row.productType)?.stack;
    if (!stack) {
      dropped.set(row.productType, (dropped.get(row.productType) ?? 0) + 1);
      continue;
    }
    if (!row.tradeDate || !row.directedQuantity) {
      console.log("SOMA trade row unusable for Holdings over time", row);
      const from = row.tradeDate ?? "";
      if (badFrom === null || from < badFrom) badFrom = from;
      continue;
    }
    if (row.tradeDate > upTo) continue;
    let day = byDate.get(row.tradeDate);
    if (!day) {
      day = zeroStacks();
      byDate.set(row.tradeDate, day);
    }
    day[stack] = day[stack].plus(row.directedQuantity);
  }
  if (dropped.size > 0) {
    console.log(
      "SOMA trade rows outside the Treasury scope dropped",
      Object.fromEntries(dropped)
    );
  }
  return { byDate, badFrom };
}

/**
 * Holdings over time up to `asOf` (a Wednesday): par per stack at every
 * Wednesday from the first one on or after the earliest trade. Cash legs
 * are dropped; other rows outside the Treasury scope are dropped and
 * logged. Null, with the reason logged, when a Treasury row on or before
 * `asOf` has no quantity, one has no trade date (never a partial series),
 * or no Treasury row is on or before `asOf`.
 */
export function somaHistory(
  rows: SomaTradeRow[],
  asOf: string
): SomaHistoryView | null {
  return somaHistoryWalk(somaHistoryByDate(rows, asOf), asOf);
}

/** The second half of somaHistory: the weekly series up to `asOf` from
 * the per-date sums, which may run past it (the cached whole history). */
export function somaHistoryWalk(
  history: SomaHistoryByDate,
  asOf: string
): SomaHistoryView | null {
  const { byDate, badFrom } = history;
  if (badFrom !== null && badFrom <= asOf) return null;
  const dates = [...byDate.keys()].filter((d) => d <= asOf).sort();
  if (dates.length === 0) return null;
  // The first Wednesday on or after the earliest trade.
  const ahead = (3 - new Date(Date.parse(dates[0])).getUTCDay() + 7) % 7;
  const firstWeek = new Date(Date.parse(dates[0]) + ahead * DAY_MS)
    .toISOString()
    .slice(0, 10);
  if (firstWeek > asOf) return null;

  const held = zeroStacks();
  const points: SomaHistoryPoint[] = [];
  let next = 0;
  for (
    let ms = Date.parse(firstWeek);
    ms <= Date.parse(asOf);
    ms += 7 * DAY_MS
  ) {
    const week = new Date(ms).toISOString().slice(0, 10);
    for (; next < dates.length && dates[next] <= week; next++) {
      const day = byDate.get(dates[next]) as Record<SomaStack, Decimal>;
      for (const stack of SOMA_STACKS) {
        held[stack] = held[stack].plus(day[stack]);
      }
    }
    const par = {} as Record<SomaStack, string>;
    let total = new Decimal(0);
    for (const stack of SOMA_STACKS) {
      par[stack] = held[stack].toFixed();
      total = total.plus(held[stack]);
    }
    points.push({ week, par, total: total.toFixed() });
  }
  return { firstWeek, points };
}

/** US-365: a ledger position from Maturity mix over time's search as a
 * SomaMixRow. */
export function somaMixRowOf(position: PositionT): SomaMixRow {
  const out: SomaMixRow = {
    tradeDate: null,
    maturityDate: null,
    productType: "",
    directedQuantity: null,
  };
  for (const entry of position.getFields()) {
    if (entry.getField() === FieldProto.PRODUCT_TYPE) {
      out.productType = enumNameOf(entry, ProductTypeProto);
    } else if (
      entry.getField() === FieldProto.TRADE_DATE &&
      entry.getFieldValuePacked()
    ) {
      out.tradeDate = isoDate(Position.unpackField(entry));
    } else if (
      entry.getField() === FieldProto.MATURITY_DATE &&
      entry.getFieldValuePacked()
    ) {
      out.maturityDate = isoDate(Position.unpackField(entry));
    }
  }
  for (const entry of position.getMeasures()) {
    if (entry.getMeasure() === MeasureProto.DIRECTED_QUANTITY) {
      out.directedQuantity =
        fromDecimalProto(entry.getMeasureDecimalValue()) || null;
    }
  }
  return out;
}

/** The mix's rows in the Treasury scope; the rest (cash legs included) are
 * dropped and logged. */
export function somaMixTreasuryRows(rows: SomaMixRow[]): SomaMixRow[] {
  const dropped = new Map<string, number>();
  const kept = rows.filter((row) => {
    if (TREASURY_TYPES.has(row.productType)) return true;
    dropped.set(row.productType, (dropped.get(row.productType) ?? 0) + 1);
    return false;
  });
  if (dropped.size > 0) {
    console.log(
      "SOMA mix rows outside the Treasury scope dropped",
      Object.fromEntries(dropped)
    );
  }
  return kept;
}

function zeroStacks(): Record<SomaStack, Decimal> {
  const zero = new Decimal(0);
  return { bills: zero, notesBonds: zero, tips: zero, frns: zero };
}

/** The position search for one week: SOMA trades on or before it, valued
 * as of the end of its UTC day, grouped by `fields`, with `measures`. */
export function somaRequest(
  asOf: string,
  fields = SOMA_FIELDS,
  measures = SOMA_MEASURES
): QueryPositionRequestT {
  const [y, m, d] = asOf.split("-").map(Number);
  const filter = new PositionFilter();
  filter.addEqualsFilter(FieldProto.PORTFOLIO_NAME, SOMA_PORTFOLIO_NAME);
  // Local midnight: the filter serialises a Date with local-time getters.
  filter.addFilter(
    FieldProto.TRADE_DATE,
    PositionFilterOperator.LESS_THAN_OR_EQUALS,
    new Date(y, m - 1, d)
  );
  return new QueryPositionRequest(
    filter,
    PositionTypeProto.TRANSACTION,
    PositionViewProto.DEFAULT_VIEW,
    fields,
    measures,
    ZonedDateTime.from(new Date(`${asOf}T23:59:59Z`))
  );
}

async function fetchRows(
  asOf: string,
  fields: number[]
): Promise<SomaRow[] | null> {
  try {
    const positions = await searchPositions(
      somaRequest(asOf, fields).toProto()
    );
    return positions.map(somaRowOf);
  } catch (error) {
    // The message only: the error object can carry request metadata.
    console.log(
      `Could not fetch SOMA holdings for ${asOf}`,
      (error as Error)?.message
    );
    return null;
  }
}

/**
 * Every section of /free/soma for the H.4.1 week of `requestedAsOf`
 * (?asOf=, snapped to its Wednesday; the latest week when missing, invalid
 * or after `now`).
 */
export async function fetchFreeSoma(
  requestedAsOf: string | null,
  now: Date
): Promise<SomaPageData> {
  const today = now.toISOString().slice(0, 10);
  const asOf = somaWeek(requestedAsOf, today);
  const base = { asOf, asOfLabel: weekLabel(asOf), today };
  const [rows, prior] = await Promise.all([
    fetchRows(asOf, SOMA_POSITION_FIELDS),
    // Totals only: the year-ago rows never feed Positions by CUSIP.
    fetchRows(minusDays(asOf, PRIOR_WEEK_DAYS), SOMA_FIELDS),
  ]);
  return { ...base, ...somaRowsToView(rows, asOf, prior) };
}

/** A search raced against SOMA_HISTORY_TIMEOUT_MS. searchPositions takes
 * no deadline, so a timed-out search is not cancelled: it runs on to its
 * end, and its late result or error is ignored here. */
async function withTimeout<T>(search: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  search.catch(() => undefined);
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`no answer in ${SOMA_HISTORY_TIMEOUT_MS} ms`)),
      SOMA_HISTORY_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([search, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The latest of the rows' trade dates, or null when none has one. */
function latestDate(rows: { tradeDate: string | null }[]): string | null {
  let latest: string | null = null;
  for (const { tradeDate } of rows) {
    if (tradeDate && (latest === null || tradeDate > latest)) {
      latest = tradeDate;
    }
  }
  return latest;
}

/**
 * US-365: Holdings over time's one search for every trade up to `upTo`,
 * summed per date: what the cache holds, with the latest trade date it
 * read. Null, logged, when the search fails, times out or returns nothing.
 */
export async function fetchSomaHistoryByDate(
  upTo: string
): Promise<Computed<SomaHistoryByDate> | null> {
  const started = Date.now();
  try {
    const positions = await withTimeout(
      searchPositions(
        somaRequest(upTo, SOMA_HISTORY_FIELDS, SOMA_HISTORY_MEASURES).toProto()
      )
    );
    const rows = positions.map(somaTradeRowOf);
    const latestWeek = latestDate(rows);
    console.log(
      `SOMA history for ${upTo}: ${positions.length} rows, in ${
        Date.now() - started
      } ms`
    );
    return latestWeek
      ? { latestWeek, value: somaHistoryByDate(rows, upTo) }
      : null;
  } catch (error) {
    // The message only: the error object can carry request metadata.
    console.log(
      `Could not fetch SOMA history for ${upTo} after ${
        Date.now() - started
      } ms`,
      (error as Error)?.message
    );
    return null;
  }
}

/**
 * Holdings over time for the week `asOf`, from one search for every week.
 * Never rejects: a failed or empty search, unusable rows, or no answer
 * within SOMA_HISTORY_TIMEOUT_MS all resolve to unavailable, naming the
 * week. Logs how long it took. Uncached: the page reads it through
 * somaHistoryCache instead.
 */
export async function fetchSomaHistory(
  asOf: string
): Promise<Section<SomaHistoryView>> {
  const history = await fetchSomaHistoryByDate(asOf);
  const view = history && somaHistoryWalk(history.value, asOf);
  return view
    ? { ok: true, data: view }
    : { ok: false, message: somaUnavailable(weekLabel(asOf)) };
}

/**
 * US-365: Maturity mix over time's one search for every trade up to
 * `upTo`, as every week's mix: what the cache holds, with the latest trade
 * date it read. Null, logged, when the search fails, times out or gives no
 * week.
 */
export async function fetchSomaMixWeeks(
  upTo: string
): Promise<Computed<SomaMixWeeks> | null> {
  const started = Date.now();
  try {
    const positions = await withTimeout(
      searchPositions(
        somaRequest(upTo, SOMA_MIX_FIELDS, SOMA_MIX_MEASURES).toProto()
      )
    );
    const rows = positions.map(somaMixRowOf);
    const latestWeek = latestDate(rows);
    const mix = somaMixWeeks(somaMixTreasuryRows(rows), upTo);
    console.log(
      `SOMA maturity mix for ${upTo}: ${positions.length} rows, ${
        mix?.weeks.length ?? 0
      } weeks, in ${Date.now() - started} ms`
    );
    return latestWeek && mix ? { latestWeek, value: mix } : null;
  } catch (error) {
    // The message only: the error object can carry request metadata.
    console.log(
      `Could not fetch SOMA maturity mix for ${upTo} after ${
        Date.now() - started
      } ms`,
      (error as Error)?.message
    );
    return null;
  }
}

/** US-365: the ledger's latest SOMA trade date on or before `upTo`, or
 * null when it has none; throws when the search fails or times out. */
export async function fetchSomaLatestTrade(
  upTo: string
): Promise<string | null> {
  const positions = await withTimeout(
    searchPositions(
      somaRequest(upTo, SOMA_PROBE_FIELDS, SOMA_HISTORY_MEASURES).toProto()
    )
  );
  return latestDate(positions.map(somaTradeRowOf));
}

/** US-365: the whole-history results, per process (see soma-cache.ts). */
export const somaHistoryCache =
  createWeekCache<SomaHistoryByDate>("SOMA history");
export const somaMixCache = createWeekCache<SomaMixWeeks>("SOMA maturity mix");

/** Empties both caches: for tests. */
export function resetSomaCaches(): void {
  somaHistoryCache.reset();
  somaMixCache.reset();
}

/**
 * Both routes' load (US-317): fetchFreeSoma's sections, awaited, and
 * Holdings over time under `streamed`, started at once but not awaited, so
 * a slow or failed history never holds up the rest of the page. US-365:
 * Maturity mix over time likewise, from its own search, started once the
 * history's has settled. Both read through their caches for the latest week, then cut
 * to the page's week.
 */
export async function loadFreeSoma(
  requestedAsOf: string | null,
  now: Date
): Promise<SomaPageWithHistory> {
  const page = fetchFreeSoma(requestedAsOf, now);
  const today = now.toISOString().slice(0, 10);
  const asOf = somaWeek(requestedAsOf, today);
  const unavailable = {
    ok: false as const,
    message: somaUnavailable(weekLabel(asOf)),
  };
  // The caches hold every trade up to the latest week; a picked week is
  // cut from that.
  const upTo = somaWeek(null, today);
  // One probe per request, shared by both caches when both check.
  let latest: Promise<string | null> | undefined;
  const probe = () => (latest ??= fetchSomaLatestTrade(upTo));
  const byDate = somaHistoryCache.get(
    upTo,
    (week) => fetchSomaHistoryByDate(week),
    probe
  );
  // The mix's search starts once the holdings' has settled: run side by
  // side on the host, it slowed the holdings search by about half
  // (scripts/time-soma-load.ts). Registered first, so it starts before
  // the history resolves.
  const startMix = () =>
    somaMixCache.get(upTo, (week) => fetchSomaMixWeeks(week), probe);
  const mixWeeks = byDate.then(startMix, startMix);
  const history: Promise<Section<SomaHistoryView>> = byDate
    .then((sums) => {
      const view = sums && somaHistoryWalk(sums, asOf);
      return view ? { ok: true as const, data: view } : unavailable;
    })
    .catch(() => unavailable);
  const mix: Promise<Section<SomaMixView>> = mixWeeks
    .then((weeks) => {
      const view = weeks && somaMixView(weeks, asOf);
      return view ? { ok: true as const, data: view } : unavailable;
    })
    .catch(() => unavailable);
  return { ...(await page), streamed: { history, mix } };
}
