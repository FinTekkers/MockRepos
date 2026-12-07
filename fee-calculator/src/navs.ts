// NAV paths: the input to both fee calculations. A path is a list of
// { date, nav } observations, strictly increasing in date, with a positive
// total fund NAV and no capital flows in between (series accounting and
// equalisation are out of scope; see the README). Request bodies give
// either an inline path ("navs") or the id of a sample in data/samples.json.
import { readFileSync } from "node:fs";
import { FeeError } from "./errors.js";
import { Dec, parseDate, parseDecimal } from "./money.js";

export interface NavPoint {
  date: string;
  nav: Dec;
}

export interface Sample {
  id: string;
  name: string;
  frequency: string;
  description: string;
  navs: NavPoint[];
}

export const MAX_POINTS = 5000;

export function parseNavs(raw: unknown, field = "navs"): NavPoint[] {
  if (!Array.isArray(raw)) throw new FeeError(400, `${field} must be an array of { date, nav }`);
  if (raw.length < 2) throw new FeeError(400, `${field} needs at least two observations (a start and an end)`);
  if (raw.length > MAX_POINTS) throw new FeeError(400, `${field} has more than ${MAX_POINTS} observations`);
  const out = raw.map((p, i) => {
    if (!p || typeof p !== "object") throw new FeeError(400, `${field}[${i}] must be { date, nav }`);
    const o = p as Record<string, unknown>;
    return { date: parseDate(o.date, `${field}[${i}].date`), nav: parseDecimal(o.nav, `${field}[${i}].nav`, { min: 0, minExclusive: true }) };
  });
  for (let i = 1; i < out.length; i++) {
    if (out[i].date <= out[i - 1].date) throw new FeeError(400, `${field}[${i}].date must be after ${out[i - 1].date}`);
  }
  return out;
}

export const DEFAULT_SAMPLES_FILE = new URL("../data/samples.json", import.meta.url);

export function loadSamples(file: string | URL = DEFAULT_SAMPLES_FILE): Sample[] {
  const doc = JSON.parse(readFileSync(file, "utf8")) as { samples?: unknown };
  if (!Array.isArray(doc.samples)) throw new Error(`${file}: expected { "samples": [...] }`);
  return doc.samples.map((s: any, i: number) => {
    try {
      return { id: String(s.id), name: String(s.name), frequency: String(s.frequency), description: String(s.description), navs: parseNavs(s.navs, `samples[${i}].navs`) };
    } catch (e) {
      if (e instanceof FeeError) throw new Error(`${file}: ${e.message}`);
      throw e;
    }
  });
}

/** The path for a request body: { sample: id } or { navs: [...] }, not both. */
export function navsFromBody(body: Record<string, unknown>, samples: Sample[]): { navs: NavPoint[]; sample?: string } {
  if (body.sample !== undefined && body.navs !== undefined) throw new FeeError(400, "give either sample or navs, not both");
  if (body.sample !== undefined) {
    const s = samples.find((x) => x.id === body.sample);
    if (!s) throw new FeeError(404, `no sample with id ${String(body.sample)}`);
    return { navs: s.navs, sample: s.id };
  }
  if (body.navs === undefined) throw new FeeError(400, "navs (an array of { date, nav }) or sample is required");
  return { navs: parseNavs(body.navs) };
}
