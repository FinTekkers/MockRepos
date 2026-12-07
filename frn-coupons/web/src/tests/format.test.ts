import { describe, expect, test } from "vitest";
import { bp, dateLabel, pct, per100, usd } from "$lib/frn/format";

test("format helpers", () => {
  expect(dateLabel("2026-10-31", true)).toBe("Sat 31 Oct 2026");
  expect(dateLabel(null)).toBe("—");
  expect(pct(0.038521481)).toBe("3.8521481%");
  expect(bp(0.00159)).toBe("15.9 bp");
  expect(per100(0.01047989)).toBe("1.047989");
  expect(usd(10479.89)).toBe("10,479.89");
});
