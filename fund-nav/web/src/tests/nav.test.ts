// The NAV engine: a tiny hand-worked fund, then the illustrative fund on the
// recorded closes, checked against hand arithmetic and against an
// independent second computation (Python Decimal, see the README).
import { describe, expect, test } from "vitest";
import { navDates, runNav, type NavRow } from "$lib/nav/nav";
import { Dec } from "$lib/nav/money";
import type { Closes, FundSpec, Order } from "$lib/nav/types";
import { loadFund } from "$lib/server/fund";

// --- A tiny synthetic fund, small enough to work by hand. ---
const tiny: FundSpec = {
  name: "tiny (test)",
  currency: "USD",
  inception: "2026-01-02",
  initialUnits: "1000",
  initialCash: "10000.00",
  holdings: [{ kind: "equity", id: "EQ", name: "test equity", shares: "1000" }],
  fees: { managementRate: "0.0365", adminFeeAnnual: "365.00" }, // 0.01% and $1 a day
  dealing: { cutoff: "12:00", timeZone: "America/New_York" },
  swing: { threshold: "0.02", factor: "0.0025" },
};
const tinyCloses: Closes = {
  EQ: [
    { date: "2026-01-02", price: "100" }, // Friday
    { date: "2026-01-05", price: "110" }, // Monday
  ],
};
const tinyOrders: Order[] = [
  { id: "S1", investor: "a", type: "subscription", amount: "11000.00", receivedAt: "2026-01-02T09:00" },
  { id: "R1", investor: "b", type: "redemption", units: "50", receivedAt: "2026-01-05T10:00" },
];

describe("tiny fund, by hand", () => {
  const { rows, deals } = runNav(tiny, tinyCloses, tinyOrders, { swing: false });
  test("day 1: NAV = 1,000 x 100 + 10,000 cash; no fees on the first day", () => {
    expect(rows[0]).toMatchObject({ days: 0, nav: "110000.00", navPerShare: "110.0000", managementFee: "0.00", adminFee: "0.00" });
    expect(deals[0]).toMatchObject({ orderId: "S1", price: "110.0000", units: "100.000", cash: "11000.00", late: false });
    expect(rows[0]).toMatchObject({ unitsAfter: "1100.000", navAfterDealing: "121000.00", cashAfter: "21000.00" });
  });
  test("day 2 (Monday): three days of fees on the post-dealing NAV", () => {
    // mgmt 121,000 x 3.65% x 3/365 = 36.30; admin 365 x 3/365 = 3.00
    // NAV 110,000 + 21,000 - 39.30 = 130,960.70; / 1,100 units = 119.05518 -> 119.0552
    expect(rows[1]).toMatchObject({ days: 3, managementFee: "36.30", adminFee: "3.00", accruedExpenses: "39.30", nav: "130960.70", navPerShare: "119.0552" });
    // 50 units x 119.0552 = 5,952.76
    expect(deals[1]).toMatchObject({ units: "-50.000", cash: "-5952.76" });
    expect(rows[1].unitsAfter).toBe("1050.000");
  });
  test("with swing on, the 10% inflow on day 1 deals at 110 x 1.0025", () => {
    const r = runNav(tiny, tinyCloses, tinyOrders);
    expect(r.rows[0].swung).toBe("up");
    // 11,000 / 110.2750 = 99.75062 -> 99.751 units
    expect(r.deals[0]).toMatchObject({ price: "110.2750", units: "99.751" });
  });
  test("an order after the last NAV date stays pending", () => {
    const r = runNav(tiny, tinyCloses, [...tinyOrders, { id: "S2", investor: "c", type: "subscription", amount: "1", receivedAt: "2026-01-05T13:00" }]);
    expect(r.pending).toEqual([{ orderId: "S2", receivedAt: "2026-01-05T13:00" }]);
  });
  test("redeeming more units than are outstanding throws", () => {
    const big: Order = { id: "R9", investor: "z", type: "redemption", units: "5000", receivedAt: "2026-01-02T09:00" };
    expect(() => runNav(tiny, tinyCloses, [big])).toThrow(/more units than are outstanding/);
  });
  test("a fund with no equity, or no closes after inception, is rejected", () => {
    expect(() => runNav({ ...tiny, holdings: [] }, tinyCloses, [])).toThrow(/at least one equity/);
    expect(() => runNav({ ...tiny, inception: "2027-01-01" }, tinyCloses, [])).toThrow(/no NAV dates/);
  });
});

// --- The illustrative fund on the recorded closes. ---
const data = loadFund();
const on = (rows: NavRow[], d: string) => {
  const r = rows.find((x) => x.date === d);
  if (!r) throw new Error(`no row ${d}`);
  return r;
};

describe("illustrative fund", () => {
  const { rows, deals, pending } = runNav(data.fund, data.closes, data.orders);

  test("61 NAV dates, 1 Sep - 25 Nov 2026 (equity trading days)", () => {
    expect(navDates(data.fund, data.closes)).toHaveLength(61);
    expect([rows[0].date, rows.at(-1)!.date]).toEqual(["2026-09-01", "2026-11-25"]);
  });
  test("Treasury prices carry forward on the bond-market holidays only (12 Oct, 11 Nov)", () => {
    const carried = rows.filter((r) => r.holdings.some((h) => h.carried)).map((r) => r.date);
    expect(carried).toEqual(["2026-10-12", "2026-11-11"]);
    expect(on(rows, "2026-10-12").treasuries).toBe(on(rows, "2026-10-09").treasuries);
  });
  test("every row: NAV = assets at market + accrued income + cash - accrued expenses", () => {
    for (const r of rows) {
      const nav = new Dec(r.assetsAtMarket).plus(r.accruedIncome).plus(r.cash).minus(r.accruedExpenses);
      expect(nav.toFixed(2), r.date).toBe(r.nav);
      expect(new Dec(r.nav).div(r.unitsBefore).toDecimalPlaces(4).toFixed(4), r.date).toBe(r.navPerShare);
    }
  });
  test("1 Sep by hand: 26,000 SPY x 759.893066 + 40,000 XLK x 183.425949 + Treasuries + accrued + cash", () => {
    // Equities 19,757,219.716 + 7,337,037.96 = 27,094,257.68
    // Treasuries 12m x 99.90625% + 10m x 94.28125% = 11,988,750 + 9,428,125 = 21,416,875
    // Accrued 133,401.64 + 118,478.26 = 251,879.90; cash 1,500,000
    expect(rows[0]).toMatchObject({ equities: "27094257.68", treasuries: "21416875.00", accruedIncome: "251879.90", nav: "50263012.58", navPerShare: "100.5260" });
  });
  test("2 Sep: management fee on 1 Sep's NAV for one day, admin 60,000/365", () => {
    // 50,263,012.58 x 0.75% / 365 = 1,032.801 -> 1,032.80; 60,000 / 365 = 164.38
    expect(on(rows, "2026-09-02")).toMatchObject({ days: 1, managementFee: "1032.80", adminFee: "164.38" });
  });
  test("accrued expenses are paid from cash on the last NAV date of each month, NAV unchanged", () => {
    const sep30 = on(rows, "2026-09-30");
    expect(sep30.expensesPaid).toBe(sep30.accruedExpenses);
    expect(new Dec(sep30.cash).minus(sep30.expensesPaid).toFixed(2)).toBe(sep30.cashAfter);
    expect(on(rows, "2026-10-01").accruedExpenses).toBe(new Dec(on(rows, "2026-10-01").managementFee).plus("164.38").toFixed(2));
    expect(rows.filter((r) => r.expensesPaid !== "0.00").map((r) => r.date)).toEqual(["2026-09-30", "2026-10-30"]);
  });
  test("the 15 Nov coupon arrives Monday 16 Nov: cash +200,000, accrued income drops by ~the same", () => {
    const fri = on(rows, "2026-11-13");
    const mon = on(rows, "2026-11-16");
    expect(mon.couponsReceived).toBe("200000.00");
    expect(new Dec(mon.cash).minus(fri.cashAfter).toFixed(2)).toBe("200000.00");
    expect(new Dec(fri.accruedIncome).minus(mon.accruedIncome).toNumber()).toBeGreaterThan(190000);
  });
  test("forward pricing: late and weekend orders deal at the next NAV date", () => {
    const by = Object.fromEntries(deals.map((d) => [d.orderId, d]));
    expect(by["S-002"]).toMatchObject({ dealingDate: "2026-09-16", late: true });
    expect(by["S-003"]).toMatchObject({ dealingDate: "2026-10-05", late: true }); // Saturday
    expect(by["S-005"]).toMatchObject({ dealingDate: "2026-11-11", late: true }); // 12:30
    expect(by["R-003"]).toMatchObject({ dealingDate: "2026-10-21", late: false }); // 11:59
    expect(pending).toEqual([]);
  });
  test("swing: 16 Sep up (net +2.40%), 21 Oct down (net -2.34%), nowhere else", () => {
    expect(rows.filter((r) => r.swung).map((r) => [r.date, r.swung])).toEqual([
      ["2026-09-16", "up"],
      ["2026-10-21", "down"],
    ]);
    expect(on(rows, "2026-09-16")).toMatchObject({ navPerShare: "99.7034", dealingPrice: "99.9527", netFlowRatio: "0.023953" });
    expect(on(rows, "2026-10-21")).toMatchObject({ navPerShare: "101.0776", dealingPrice: "100.8249" });
  });
  test("swing off: everyone deals at NAV per share", () => {
    const off = runNav(data.fund, data.closes, data.orders, { swing: false });
    expect(off.rows.every((r) => r.dealingPrice === r.navPerShare && r.swung === null)).toBe(true);
  });
  test("the swing protects the investors who stay: next day's NAV/share is higher with it", () => {
    const off = runNav(data.fund, data.closes, data.orders, { swing: false });
    for (const d of ["2026-09-17", "2026-10-22"]) {
      expect(Number(on(rows, d).navPerShare), d).toBeGreaterThan(Number(on(off.rows, d).navPerShare));
    }
  });
  test("units reconcile: initial + issued - redeemed", () => {
    const issued = deals.filter((d) => d.type === "subscription").reduce((a, d) => a.plus(d.units), new Dec(0));
    const redeemed = deals.filter((d) => d.type === "redemption").reduce((a, d) => a.minus(d.units), new Dec(0));
    expect(new Dec("500000").plus(issued).minus(redeemed).toFixed(3)).toBe(rows.at(-1)!.unitsAfter);
  });
  test("matches the independent Python Decimal computation on five dates", () => {
    // date: [NAV, NAV/share, dealing price, units after dealing, cash after dealing (before any month-end payment)]
    const second: Record<string, string[]> = {
      "2026-09-01": ["50263012.58", "100.5260", "100.5260", "500000.000", "1500000.00"],
      "2026-09-16": ["50098271.85", "99.7034", "99.9527", "514478.495", "2950000.00"],
      "2026-10-21": ["51995074.93", "101.0776", "100.8249", "502382.760", "1697470.52"],
      "2026-11-16": ["49750608.16", "97.5660", "97.5660", "509917.472", "2610722.09"],
      "2026-11-25": ["48852459.31", "96.2767", "96.2767", "507417.472", "2375396.59"],
    };
    for (const [d, [nav, nps, px, u, cash]] of Object.entries(second)) {
      const r = on(rows, d);
      expect([r.nav, r.navPerShare, r.dealingPrice, r.unitsAfter, new Dec(r.cashAfter).plus(r.expensesPaid).toFixed(2)], d).toEqual([nav, nps, px, u, cash]);
    }
  });
});
