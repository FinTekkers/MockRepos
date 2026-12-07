// FIX 4.4 validation: the samples, then one rule at a time. Messages are
// rebuilt with buildFix where only the rule under test should fail.
import { describe, expect, test } from "vitest";
import { buildFix, parseFix } from "../src/fix/parse.js";
import { validate, type Issue } from "../src/fix/validate.js";
import { sampleFile, sample, setField } from "./helpers.js";

const check = (text: string) => validate(parseFix(text));
const codes = (issues: Issue[]) => issues.map((i) => i.code);

const HEADER = (t: string): [number, string][] => [
  [35, t],
  [49, "S"],
  [56, "T"],
  [34, "1"],
  [52, "20261207-14:30:00"],
];
const NOS: [number, string][] = [
  ...HEADER("D"),
  [11, "C1"],
  [55, "DEMO"],
  [54, "1"],
  [60, "20261207-14:30:00"],
  [38, "100"],
  [40, "2"],
  [44, "10.5"],
];
const without = (fields: [number, string][], ...tags: number[]) => fields.filter(([t]) => !tags.includes(t));
const replace = (fields: [number, string][], tag: number, value: string) =>
  fields.map(([t, v]) => [t, t === tag ? value : v] as [number, string]);

describe("the samples", () => {
  test("each sample validates as its `expect` says", () => {
    for (const s of sampleFile.samples) {
      const r = check(s.message);
      expect(r.valid, s.name).toBe(s.expect.valid);
      expect(codes(r.errors), s.name).toEqual(s.expect.errors ?? []);
    }
  });

  test("the broken samples name the tag and both numbers", () => {
    expect(check(sample("bad-checksum").message).errors[0]).toEqual({
      code: "CHECKSUM",
      tag: 10,
      message: "CheckSum(10) is 000 but the bytes sum to 162",
    });
    expect(check(sample("bad-body-length").message).errors[0].message).toBe(
      "BodyLength(9) is 175 but the body is 172 bytes",
    );
    expect(check(sample("missing-required-tags").message).errors.map((e) => e.tag)).toEqual([39, 151, 31]);
  });
});

describe("framing", () => {
  test("FIX 4.2 is refused, and so is a Logon (not D, 8 or F)", () => {
    const r = check("8=FIX.4.2|9=65|35=A|49=SERVER|56=CLIENT|34=177|52=20090107-18:15:16|98=0|108=30|10=062|");
    expect(codes(r.errors)).toEqual(["BEGIN_STRING", "UNSUPPORTED_MSG_TYPE"]);
  });

  test("8, 9, 35 must lead and 10 must end, with a final delimiter", () => {
    const ok = buildFix(NOS);
    const swapped = ok.replace(/^8=FIX.4.4\|(9=\d+)\|/, "$1|8=FIX.4.4|");
    expect(codes(check(swapped).errors)).toEqual(expect.arrayContaining(["FIELD_ORDER", "FIELD_ORDER"]));
    expect(codes(check(ok.slice(0, -1)).errors)).toEqual(["TRAILING_DELIMITER"]);
    expect(codes(check(ok.replace(/10=(\d{3})\|$/, "10=$1|58=late|")).errors)).toContain("FIELD_ORDER");
  });

  test("CheckSum must be three digits; BodyLength digits", () => {
    expect(check(buildFix(NOS).replace(/10=(\d{3})\|$/, "10=7|")).errors[0].message).toMatch(/three digits/);
    expect(codes(check(setField(buildFix(NOS), 9, "x")).errors)).toContain("BODY_LENGTH");
  });
});

describe("tags and values", () => {
  test("a minimal limit NewOrderSingle is valid", () => {
    expect(check(buildFix(NOS))).toMatchObject({
      valid: true,
      errors: [],
      warnings: [],
      msgTypeName: "NewOrderSingle",
    });
  });

  test("every required header and body tag is reported when missing", () => {
    const r = check(buildFix(without(NOS, 49, 34, 11, 60)));
    expect(r.errors.map((e) => [e.code, e.tag])).toEqual([
      ["MISSING_TAG", 49],
      ["MISSING_TAG", 34],
      ["MISSING_TAG", 11],
      ["MISSING_TAG", 60],
    ]);
  });

  test("duplicates and empty values are errors", () => {
    expect(codes(check(buildFix([...NOS, [55, "DEMO2"]])).errors)).toEqual(["DUPLICATE_TAG"]);
    expect(codes(check(buildFix(replace(NOS, 11, ""))).errors)).toEqual(["EMPTY_VALUE"]);
  });

  test("bad formats are BAD_FORMAT errors naming the tag", () => {
    const cases: [number, string, RegExp][] = [
      [52, "2026-12-07 14:30:00", /UTC timestamp/],
      [60, "20261207-25:00:00", /UTC timestamp/],
      [38, "-100", /non-negative decimal/],
      [38, "1e3", /non-negative decimal/],
      [44, "ten", /decimal number/],
      [34, "0", /positive integer/],
      [54, "12", /single character/],
    ];
    for (const [tag, value, msg] of cases) {
      const r = check(buildFix(replace(NOS, tag, value)));
      expect(r.errors, `${tag}=${value}`).toEqual([
        expect.objectContaining({ code: "BAD_FORMAT", tag, message: expect.stringMatching(msg) }),
      ]);
    }
  });

  test("dates must exist, currencies must be ISO codes", () => {
    const er = sample("execution-report-partial-fill").message;
    expect(codes(check(setField(er, 75, "20261301")).errors)).toContain("BAD_FORMAT");
    expect(codes(check(setField(er, 64, "20270229")).errors)).toContain("BAD_FORMAT");
    expect(codes(check(setField(er, 15, "usd")).errors)).toContain("BAD_FORMAT");
  });

  test("enumerated values are checked", () => {
    const r = check(buildFix(replace(NOS, 54, "Z")));
    expect(r.errors).toEqual([{ code: "BAD_ENUM", tag: 54, message: 'Side(54) "Z" is not a valid value' }]);
  });

  test("an unknown tag is a warning, not an error", () => {
    const r = check(buildFix([...NOS, [5000, "x"]]));
    expect(r.valid).toBe(true);
    expect(codes(r.warnings)).toEqual(["UNKNOWN_TAG"]);
  });
});

describe("conditionally required tags", () => {
  test("NewOrderSingle: OrderQty or CashOrderQty; Price on limits; StopPx on stops; no Price on market", () => {
    expect(codes(check(buildFix(without(NOS, 38))).errors)).toEqual(["CONDITIONAL_TAG"]);
    expect(check(buildFix([...without(NOS, 38), [152, "1000.00"]])).valid).toBe(true);
    expect(check(buildFix(replace(NOS, 40, "4"))).errors.map((e) => e.tag)).toEqual([99]);
    expect(check(buildFix(replace(NOS, 40, "1"))).errors[0].message).toMatch(/must not be sent on a market order/);
  });

  test("ExecutionReport: LastQty and LastPx only when ExecType is F", () => {
    const er = sample("execution-report-new").message;
    expect(check(er).valid).toBe(true);
    const asTrade = parseFix(er)
      .fields.filter((f) => ![8, 9, 10].includes(f.tag))
      .map((f) => [f.tag, f.tag === 150 ? "F" : f.value] as [number, string]);
    expect(check(buildFix(asTrade)).errors.map((e) => e.tag)).toEqual([32, 31]);
  });

  test("OrderCancelRequest: needs OrderQty or CashOrderQty", () => {
    const f = parseFix(sample("order-cancel-request").message).fields.filter((x) => ![8, 9, 10, 38].includes(x.tag));
    expect(codes(check(buildFix(f.map((x) => [x.tag, x.value]))).errors)).toEqual(["CONDITIONAL_TAG"]);
  });
});
