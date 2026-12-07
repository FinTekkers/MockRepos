import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadData } from "../src/api.js";
import { createLookup } from "../src/normalize/identifiers.js";

export const DATA_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "data");
export const data = loadData(DATA_DIR);
export const lookup = createLookup(data.identifiers);
export const sample = (file: string) => {
  const text = data.samples.get(file);
  if (text === undefined) throw new Error(`no sample ${file}`);
  return text;
};
