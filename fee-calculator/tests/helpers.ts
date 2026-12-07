import { loadSamples, parseNavs, type NavPoint } from "../src/navs.js";

export const samples = loadSamples();
export const sample = (id: string): NavPoint[] => {
  const s = samples.find((x) => x.id === id);
  if (!s) throw new Error(`no sample ${id}`);
  return s.navs;
};
/** A path from [date, nav] pairs. */
export const path = (...pts: [string, string][]): NavPoint[] => parseNavs(pts.map(([date, nav]) => ({ date, nav })));
