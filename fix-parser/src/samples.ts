// Loads data/samples.json: the SYNTHETIC sample messages (see
// scripts/write-samples.ts). SAMPLES_FILE overrides the path.
import { readFileSync } from "node:fs";

export interface Sample {
  name: string;
  description: string;
  expect: { valid: boolean; converts?: boolean; errors?: string[] };
  message: string;
}

export interface SampleFile {
  synthetic: boolean;
  label: string;
  fixVersion: string;
  samples: Sample[];
}

export function loadSamples(path = process.env.SAMPLES_FILE): SampleFile {
  const url = path ?? new URL("../data/samples.json", import.meta.url);
  const file = JSON.parse(readFileSync(url, "utf8")) as SampleFile;
  if (!Array.isArray(file.samples)) throw new Error("samples file has no samples array");
  return file;
}
