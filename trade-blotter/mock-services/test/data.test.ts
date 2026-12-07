// data/: each line's readable summary equals the summary of its decoded
// proto (the recorder's own line builders), and the universe file lists
// exactly the recorded securities.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { PortfolioProto, PriceProto, SecurityProto } from "../../shared/ledger";
import { portfolioLine, priceLine, securityLine } from "../../scripts/record";
import { DATA_DIR, bytes, readLines } from "../src/store";

describe("data/", () => {
  test("securities.jsonl summaries match their protos", () => {
    const lines = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines).toHaveLength(7);
    for (const l of lines) {
      expect(JSON.parse(securityLine(l.identifier, SecurityProto.deserializeBinary(bytes(l.proto))))).toEqual(l);
    }
  });

  test("prices.jsonl summaries match their protos, one per security", () => {
    const lines = readLines(join(DATA_DIR, "prices.jsonl"));
    for (const l of lines) {
      expect(JSON.parse(priceLine(l.identifier, PriceProto.deserializeBinary(bytes(l.proto))))).toEqual(l);
    }
    const secs = readLines(join(DATA_DIR, "securities.jsonl"));
    expect(lines.map((l) => l.securityUuid)).toEqual(secs.map((s) => s.uuid));
  });

  test("portfolios.jsonl summaries match; the universe file names every recorded security", () => {
    for (const l of readLines(join(DATA_DIR, "portfolios.jsonl"))) {
      expect(JSON.parse(portfolioLine(PortfolioProto.deserializeBinary(bytes(l.proto))))).toEqual(l);
    }
    const universe = JSON.parse(readFileSync(join(DATA_DIR, "universe.json"), "utf8"));
    expect(universe.securities.map((s: { identifier: string }) => s.identifier)).toEqual(
      readLines(join(DATA_DIR, "securities.jsonl")).map((l) => l.identifier)
    );
  });
});
