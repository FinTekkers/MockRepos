/**
 * The page's server load: two Position.Search calls (the trader book and
 * the custodian view, each picked by portfolio name), each position read
 * into a PositionRow, then reconcile() from $lib/recon/reconcile.
 *
 * Both searches ask for the same grouping and measures:
 *   fields   IDENTIFIER, SECURITY_ID, PRODUCT_TYPE, MATURITY_DATE
 *   measures DIRECTED_QUANTITY, MARKET_VALUE
 *   filters  PORTFOLIO_NAME EQUALS <portfolio>,
 *            <basis> LESS_THAN_OR_EQUALS <as-of>   (TRADE_DATE for the trader
 *            book, SETTLEMENT_DATE for the custodian: data/recon-config.json),
 *            MATURITY_DATE LESS_THAN_OR_EQUALS <maturityOnOrBefore>
 *   as_of    <as-of>T23:59:59Z, TRANSACTION positions, DEFAULT_VIEW
 *
 * scripts/record.ts builds its requests with reconRequest too, so the
 * mock's recorded requests are this module's, byte for byte.
 *
 * Extend here: another measure (e.g. ACCRUED_INTEREST) goes in
 * RECON_MEASURES, rowOf and the comparison in $lib/recon/reconcile.ts;
 * the data must then be re-recorded (npm run record).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
  ZonedDateTime,
  decodeDecimal,
  isUnsetDecimal,
  toCanonicalString,
  type PositionProtoT,
  type QueryPositionRequestT,
} from "../../../../shared/ledger";
import { searchPositions } from "$lib/positions";
import type { PortfolioConfig, ReconConfig } from "$lib/recon/config";
import { reconcile, type PositionRow, type ReconResult } from "$lib/recon/reconcile";

export const RECON_FIELDS = [
  FieldProto.IDENTIFIER,
  FieldProto.SECURITY_ID,
  FieldProto.PRODUCT_TYPE,
  FieldProto.MATURITY_DATE,
];
export const RECON_MEASURES = [MeasureProto.DIRECTED_QUANTITY, MeasureProto.MARKET_VALUE];

export const CONFIG_FILE =
  process.env.RECON_CONFIG ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data", "recon-config.json");

export function readConfig(file = CONFIG_FILE): ReconConfig {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Local midnight of an ISO date: PositionFilter serialises a Date with
 * local-time getters, so this is the same LocalDate in any time zone. */
function localDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** The Position.Search for one portfolio as of one date. */
export function reconRequest(
  portfolio: Pick<PortfolioConfig, "name" | "basis">,
  asOf: string,
  maturityOnOrBefore: string
): QueryPositionRequestT {
  const filter = new PositionFilter();
  filter.addEqualsFilter(FieldProto.PORTFOLIO_NAME, portfolio.name);
  filter.addFilter(
    FieldProto[portfolio.basis],
    PositionFilterOperator.LESS_THAN_OR_EQUALS,
    localDate(asOf)
  );
  filter.addFilter(
    FieldProto.MATURITY_DATE,
    PositionFilterOperator.LESS_THAN_OR_EQUALS,
    localDate(maturityOnOrBefore)
  );
  return new QueryPositionRequest(
    filter,
    PositionTypeProto.TRANSACTION,
    PositionViewProto.DEFAULT_VIEW,
    RECON_FIELDS,
    RECON_MEASURES,
    ZonedDateTime.from(new Date(`${asOf}T23:59:59Z`))
  );
}

/** An enum's name from its generated JS object (which has no reverse map). */
export function enumName(names: object, value: number): string {
  const hit = Object.entries(names).find(([, v]) => v === value);
  return hit ? hit[0] : String(value);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 16 raw bytes → "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx". */
export function uuidString(bytes: Uint8Array): string {
  const h = Buffer.from(bytes).toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** One position as a PositionRow (what reconcile() compares). */
export function rowOf(proto: PositionProtoT): PositionRow {
  const row: PositionRow = {
    identifierType: null,
    identifierValue: null,
    securityId: null,
    productType: "",
    maturityDate: null,
    quantity: "0",
    marketValue: null,
  };
  for (const entry of proto.getFieldsList()) {
    const field = entry.getField();
    if (field === FieldProto.PRODUCT_TYPE) {
      // As soma/'s enumNameOf: a string, an enum number, or packed.
      row.productType =
        entry.getStringValue() ||
        (entry.getEnumValue() > 0
          ? enumName(ProductTypeProto, entry.getEnumValue())
          : entry.getFieldValuePacked()
            ? String(Position.unpackField(entry).getValue())
            : "");
    } else if (!entry.getFieldValuePacked()) {
      continue;
    } else if (field === FieldProto.IDENTIFIER) {
      const id = Position.unpackField(entry);
      row.identifierType = enumName(IdentifierTypeProto, id.getIdentifierType());
      row.identifierValue = id.getIdentifierValue() || null;
    } else if (field === FieldProto.SECURITY_ID) {
      row.securityId = uuidString(Position.unpackField(entry).getRawUuid_asU8());
    } else if (field === FieldProto.MATURITY_DATE) {
      const d = Position.unpackField(entry);
      row.maturityDate = `${d.getYear()}-${pad(d.getMonth())}-${pad(d.getDay())}`;
    }
  }
  for (const entry of proto.getMeasuresList()) {
    const d = entry.getMeasureDecimalValue();
    const value = !d || isUnsetDecimal(d) ? null : toCanonicalString(decodeDecimal(d));
    if (entry.getMeasure() === MeasureProto.DIRECTED_QUANTITY) row.quantity = value ?? "0";
    if (entry.getMeasure() === MeasureProto.MARKET_VALUE) row.marketValue = value;
  }
  return row;
}

export interface Selection {
  trader: string;
  custodian: string;
  asOf: string;
}

export type ReconSection =
  | { ok: true; data: ReconResult }
  | { ok: false; message: string };

export interface ReconPage {
  portfolios: { name: string; label: string; role: string }[];
  asOfs: string[];
  selection: Selection;
  tolerance: ReconConfig["tolerance"];
  recon: ReconSection;
}

/** ?trader=, ?custodian=, ?asOf=, each defaulting from the config. */
export function selectionOf(params: URLSearchParams, config: ReconConfig): Selection {
  const byRole = (role: string) =>
    config.portfolios.find((p) => p.role === role)?.name ?? config.portfolios[0].name;
  return {
    trader: params.get("trader") || byRole("trader"),
    custodian: params.get("custodian") || byRole("custodian"),
    asOf: params.get("asOf") || config.asOfs[0],
  };
}

async function rowsFor(portfolio: PortfolioConfig, asOf: string, config: ReconConfig) {
  const positions = await searchPositions(
    reconRequest(portfolio, asOf, config.maturityOnOrBefore).toProto()
  );
  return positions.map((p) => rowOf(p.proto));
}

export async function loadRecon(
  params: URLSearchParams,
  config: ReconConfig = readConfig()
): Promise<ReconPage> {
  const selection = selectionOf(params, config);
  const base = {
    portfolios: config.portfolios.map(({ name, label, role }) => ({ name, label, role })),
    asOfs: config.asOfs,
    selection,
    tolerance: config.tolerance,
  };
  const trader = config.portfolios.find((p) => p.name === selection.trader);
  const custodian = config.portfolios.find((p) => p.name === selection.custodian);
  if (!trader || !custodian) {
    return { ...base, recon: { ok: false, message: "Unknown portfolio: pick one from the list." } };
  }
  try {
    const [t, c] = await Promise.all([
      rowsFor(trader, selection.asOf, config),
      rowsFor(custodian, selection.asOf, config),
    ]);
    return { ...base, recon: { ok: true, data: reconcile(t, c, config.tolerance) } };
  } catch (error) {
    // The message only: the error object can carry request metadata.
    console.log(`Could not load positions for ${selection.asOf}`, (error as Error)?.message);
    return {
      ...base,
      recon: {
        ok: false,
        message: `Unavailable for ${selection.asOf}: the positions could not be loaded.`,
      },
    };
  }
}
