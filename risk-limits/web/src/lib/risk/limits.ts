/**
 * The limits monitor: utilisation of each limit in data/limits.json over the
 * book, and its status (OK / WARN / BREACH). Pure functions; the server load
 * reads the limits file and the book and calls `monitor`.
 *
 * A limit is checked per "subject": the whole portfolio (total DV01,
 * modified duration), each security (DV01 per security) or each group
 * (concentration by product type or issuer). A limit's status is its worst
 * subject's. The safeguard (safeguard.ts) compares subjects before and
 * after a trade.
 *
 * Extend here: add a LimitKind (e.g. KEY_RATE_DV01, CONVEXITY, a maturity
 * bucket), give it an `exposures` case, and add it to data/limits.json.
 */
import { valuedRows, type BookRow } from "./book";

export type LimitKind = "TOTAL_DV01" | "SECURITY_DV01" | "CONCENTRATION" | "MODIFIED_DURATION";
export type GroupBy = "productType" | "issuer";
export type Status = "OK" | "WARN" | "BREACH";

export interface LimitDef {
  id: string;
  label: string;
  kind: LimitKind;
  /** The breach level: dollars for DV01, percent of market value for
   * CONCENTRATION, years for MODIFIED_DURATION. */
  max: number;
  /** CONCENTRATION only: what to group by. */
  by?: GroupBy;
  /** Overrides the file's warnAt for this limit (fraction of max). */
  warnAt?: number;
}

export interface LimitsConfig {
  /** WARN at this fraction of `max` (0.8 = 80%). */
  warnAt: number;
  limits: LimitDef[];
}

export interface LimitCheck {
  limitId: string;
  subject: string;
  value: number;
  max: number;
  /** value / max (1 = at the limit). */
  utilisation: number;
  status: Status;
}

export interface LimitStatus {
  limit: LimitDef;
  status: Status;
  /** The subject with the highest utilisation. */
  worst: LimitCheck;
  /** Every subject, highest utilisation first. */
  checks: LimitCheck[];
}

/** BREACH above max; WARN from warnAt × max; else OK. */
export function statusOf(value: number, max: number, warnAt: number): Status {
  if (value > max) return "BREACH";
  if (value >= warnAt * max) return "WARN";
  return "OK";
}

const PORTFOLIO = "Portfolio";

/** [subject, value] for one limit over the valued rows. */
export function exposures(limit: LimitDef, rows: BookRow[]): [string, number][] {
  const valued = valuedRows(rows);
  switch (limit.kind) {
    case "TOTAL_DV01":
      return [[PORTFOLIO, Math.abs(valued.reduce((s, r) => s + r.dv01!, 0))]];
    case "SECURITY_DV01":
      return valued.map((r) => [r.cusip, Math.abs(r.dv01!)]);
    case "CONCENTRATION": {
      const by = limit.by ?? "productType";
      const gross = valued.reduce((s, r) => s + Math.abs(r.marketValue!), 0);
      const groups = new Map<string, number>();
      for (const r of valued) groups.set(r[by], (groups.get(r[by]) ?? 0) + Math.abs(r.marketValue!));
      return [...groups].map(([g, mv]) => [g, gross === 0 ? 0 : (100 * mv) / gross]);
    }
    case "MODIFIED_DURATION": {
      // Market-value weighted.
      const mv = valued.reduce((s, r) => s + r.marketValue!, 0);
      const weighted = valued.reduce((s, r) => s + r.marketValue! * r.modifiedDuration!, 0);
      return [[PORTFOLIO, mv === 0 ? 0 : weighted / mv]];
    }
    default:
      throw new Error(`Unknown limit kind ${(limit as LimitDef).kind} (limit ${(limit as LimitDef).id})`);
  }
}

/** One limit's checks and status over `rows`. */
export function checkLimit(limit: LimitDef, rows: BookRow[], warnAt: number): LimitStatus {
  const warn = limit.warnAt ?? warnAt;
  const checks = exposures(limit, rows)
    .map(([subject, value]): LimitCheck => ({
      limitId: limit.id,
      subject,
      value,
      max: limit.max,
      utilisation: limit.max === 0 ? Infinity : value / limit.max,
      status: statusOf(value, limit.max, warn),
    }))
    .sort((a, b) => b.utilisation - a.utilisation);
  const worst = checks[0] ?? {
    limitId: limit.id,
    subject: PORTFOLIO,
    value: 0,
    max: limit.max,
    utilisation: 0,
    status: "OK" as Status,
  };
  return { limit, status: worst.status, worst, checks };
}

/** Every limit's status over `rows`, in the file's order. */
export function monitor(rows: BookRow[], config: LimitsConfig): LimitStatus[] {
  return config.limits.map((l) => checkLimit(l, rows, config.warnAt));
}

/** Checks a parsed limits file; throws naming the first problem. */
export function validateLimits(config: unknown): LimitsConfig {
  const c = config as LimitsConfig;
  if (!c || typeof c.warnAt !== "number" || c.warnAt <= 0 || c.warnAt > 1) {
    throw new Error("limits: warnAt must be a number in (0, 1]");
  }
  if (!Array.isArray(c.limits) || c.limits.length === 0) throw new Error("limits: no limits");
  const kinds: LimitKind[] = ["TOTAL_DV01", "SECURITY_DV01", "CONCENTRATION", "MODIFIED_DURATION"];
  const ids = new Set<string>();
  for (const l of c.limits) {
    if (!l.id || ids.has(l.id)) throw new Error(`limits: missing or duplicate id ${l.id}`);
    ids.add(l.id);
    if (!kinds.includes(l.kind)) throw new Error(`limits: ${l.id} has unknown kind ${l.kind}`);
    if (typeof l.max !== "number" || !(l.max > 0)) throw new Error(`limits: ${l.id} needs a positive max`);
    if (l.kind === "CONCENTRATION" && l.by !== "productType" && l.by !== "issuer") {
      throw new Error(`limits: ${l.id} must set by to productType or issuer`);
    }
  }
  return c;
}
