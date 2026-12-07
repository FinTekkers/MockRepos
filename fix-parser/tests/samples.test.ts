// data/samples.json: labelled synthetic, well-formed where it says so.
import { describe, expect, test } from "vitest";
import { parseFix } from "../src/fix/parse.js";
import { executionReportToTransaction } from "../src/fix/to-transaction.js";
import { sampleFile } from "./helpers.js";

describe("data/samples.json", () => {
  test("is labelled synthetic, and every message says so in Text(58)", () => {
    expect(sampleFile.synthetic).toBe(true);
    expect(sampleFile.label).toMatch(/SYNTHETIC/);
    for (const s of sampleFile.samples) {
      expect(parseFix(s.message).fields.find((f) => f.tag === 58)?.value, s.name).toMatch(/^SYNTHETIC SAMPLE/);
      expect(parseFix(s.message).fields.find((f) => f.tag === 49)?.value).toBe("SYNTH-BROKER");
    }
  });

  test("has unique names, covers D, 8 and F, and both delimiters", () => {
    const names = sampleFile.samples.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    const parsed = sampleFile.samples.map((s) => parseFix(s.message));
    expect(new Set(parsed.map((p) => p.msgType))).toEqual(new Set(["D", "8", "F"]));
    expect(new Set(parsed.map((p) => p.delimiter))).toEqual(new Set(["SOH", "|"]));
  });

  test("converts exactly the samples marked converts: true", () => {
    for (const s of sampleFile.samples.filter((x) => x.expect.converts !== undefined)) {
      const ok = (() => {
        try {
          executionReportToTransaction(parseFix(s.message));
          return true;
        } catch {
          return false;
        }
      })();
      expect(ok, s.name).toBe(s.expect.converts);
    }
  });
});
