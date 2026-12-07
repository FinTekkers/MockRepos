import { loadSamples, type Sample } from "../src/samples.js";

export const sampleFile = loadSamples();
export const sample = (name: string): Sample => {
  const s = sampleFile.samples.find((x) => x.name === name);
  if (!s) throw new Error(`no sample ${name}`);
  return s;
};
/** Swap one field's value in a '|' message (no length/checksum fix-up). */
export const setField = (msg: string, tag: number, value: string) =>
  msg.replace(new RegExp(`\\|${tag}=[^|]*\\|`), `|${tag}=${value}|`);
