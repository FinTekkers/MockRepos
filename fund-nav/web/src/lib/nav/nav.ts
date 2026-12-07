// The fund's daily NAV, dealing and unit register. Plain functions over the
// JSON in data/ (see types.ts); every amount is decimal.js.
//
// For each NAV date t (a date on which every equity has a recorded close),
// in order:
//   1. Prices: each holding's close on t; a Treasury with no FedInvest price
//      that day (bond-market holidays: 12 Oct, 11 Nov) carries its last
//      close forward, flagged.
//   2. Income: coupons dated after the previous NAV date and on or before t
//      are received into cash; accrued income = Treasury accrued interest
//      on t (bonds.ts).
//   3. Expenses (ACT/365, calendar days since the previous NAV date, so a
//      Monday accrues three days):
//        management fee = previous post-dealing NAV x rate x days / 365
//        admin fee      = fixed annual amount x days / 365
//      each rounded to cents and added to accrued expenses.
//   4. NAV = assets at market + accrued income + cash - accrued expenses,
//      in cents; NAV per share = NAV / units outstanding (4 dp).
//   5. Dealing (forward pricing, dealing.ts): the orders for t deal at
//      that NAV per share, swung if the net flow is over the threshold.
//      Subscriptions buy amount / price units (3 dp); redemptions pay
//      units x price (cents). Cash moves on t; units outstanding change.
//   6. On the last NAV date of a month, accrued expenses are paid from cash
//      (NAV unchanged: cash and the liability fall together).
//
// Simplifications: holdings never trade (flows sit in cash), cash earns
// nothing, capital settles on the dealing day, the equity closes are taken
// as recorded (they look dividend-adjusted, so no dividends are booked),
// no taxes, no share classes.
// Extend here: trading and cash sweeps, income distribution, share classes,
// performance fees (see fee-calculator/), T+n settlement of capital.
import { accruedInterest, couponAmount, couponsBetween } from "./bonds";
import { dealingDate, swingPrice } from "./dealing";
import { Dec, ZERO, cents, daysBetween, perShare, units as unitsDp, type Dec as D } from "./money";
import type { Closes, FundSpec, Holding, Order } from "./types";

export interface HoldingValue {
  id: string;
  price: string;
  carried: boolean;
  marketValue: string;
  accruedIncome: string;
}

export interface Deal {
  orderId: string;
  investor: string;
  type: Order["type"];
  receivedAt: string;
  dealingDate: string;
  price: string;
  units: string; // positive issued, negative redeemed
  cash: string; // positive in, negative out
  late: boolean; // received after cut-off or on a non-dealing day
}

export interface PendingOrder {
  orderId: string;
  receivedAt: string;
}

export interface NavRow {
  date: string;
  days: number;
  holdings: HoldingValue[];
  equities: string;
  treasuries: string;
  assetsAtMarket: string;
  accruedIncome: string;
  couponsReceived: string;
  cash: string; // at the valuation point, before dealing
  managementFee: string;
  adminFee: string;
  accruedExpenses: string;
  nav: string;
  unitsBefore: string;
  navPerShare: string;
  dealingPrice: string;
  swung: "up" | "down" | null;
  netFlowRatio: string;
  subscriptions: string;
  redemptions: string;
  unitsIssued: string;
  unitsRedeemed: string;
  unitsAfter: string;
  navAfterDealing: string;
  expensesPaid: string;
  cashAfter: string;
}

export interface NavResult {
  rows: NavRow[];
  deals: Deal[];
  pending: PendingOrder[];
}

export interface NavOptions {
  /** Apply swing pricing with the fund's swing terms (default true). */
  swing?: boolean;
}

/** NAV dates: every date from inception on which all equity holdings have a close. */
export function navDates(fund: FundSpec, closes: Closes): string[] {
  const equities = fund.holdings.filter((h) => h.kind === "equity");
  if (equities.length === 0) throw new Error("the fund needs at least one equity holding to set NAV dates");
  const sets = equities.map((h) => new Set((closes[h.id] ?? []).map((c) => c.date)));
  return [...sets[0]].filter((d) => d >= fund.inception && sets.every((s) => s.has(d))).sort();
}

/** The holding's close on `date`, carrying the last earlier close forward. */
export function priceOn(h: Holding, closes: Closes, date: string): { price: D; carried: boolean } {
  const series = closes[h.id] ?? [];
  let found: { price: D; carried: boolean } | undefined;
  for (const c of series) {
    if (c.date > date) break;
    found = { price: new Dec(c.price), carried: c.date !== date };
  }
  if (!found) throw new Error(`no close for ${h.id} on or before ${date}`);
  return found;
}

export function marketValue(h: Holding, price: D): D {
  return h.kind === "equity" ? new Dec(h.shares).mul(price) : new Dec(h.face).mul(price).div(100);
}

export function runNav(fund: FundSpec, closes: Closes, orders: Order[], options: NavOptions = {}): NavResult {
  const dates = navDates(fund, closes);
  if (dates.length === 0) throw new Error(`no NAV dates on or after ${fund.inception}`);
  const swing = options.swing === false ? null : fund.swing;
  const rate = new Dec(fund.fees.managementRate);
  const admin = new Dec(fund.fees.adminFeeAnnual);

  const byDate = new Map<string, { order: Order; late: boolean }[]>();
  const pending: PendingOrder[] = [];
  for (const o of orders) {
    const d = dealingDate(o, dates, fund.dealing.cutoff);
    if (!d) {
      pending.push({ orderId: o.id, receivedAt: o.receivedAt });
      continue;
    }
    const list = byDate.get(d) ?? [];
    list.push({ order: o, late: o.receivedAt.slice(0, 10) !== d });
    byDate.set(d, list);
  }

  let cash = new Dec(fund.initialCash);
  let unitsOut = new Dec(fund.initialUnits);
  let accrued = ZERO;
  let prevNav: D | undefined;
  let prevDate: string | undefined;
  const rows: NavRow[] = [];
  const deals: Deal[] = [];

  dates.forEach((date, i) => {
    // 1-2. Prices, market value, income.
    let equities = ZERO;
    let treasuries = ZERO;
    let income = ZERO;
    let coupons = ZERO;
    const holdings: HoldingValue[] = fund.holdings.map((h) => {
      const { price, carried } = priceOn(h, closes, date);
      const mv = marketValue(h, price);
      let ai = ZERO;
      if (h.kind === "equity") equities = equities.plus(mv);
      else {
        treasuries = treasuries.plus(mv);
        ai = accruedInterest(h, date);
        if (prevDate) coupons = coupons.plus(couponAmount(h).mul(couponsBetween(h, prevDate, date).length));
      }
      income = income.plus(ai);
      return { id: h.id, price: price.toString(), carried, marketValue: cents(mv).toFixed(2), accruedIncome: cents(ai).toFixed(2) };
    });
    coupons = cents(coupons);
    cash = cash.plus(coupons);

    // 3. Expenses.
    const days = prevDate ? daysBetween(prevDate, date) : 0;
    const mgmt = prevNav ? cents(prevNav.mul(rate).mul(days).div(365)) : ZERO;
    const adm = cents(admin.mul(days).div(365));
    accrued = accrued.plus(mgmt).plus(adm);

    // 4. NAV.
    const assets = cents(equities.plus(treasuries));
    const incomeC = cents(income);
    const nav = assets.plus(incomeC).plus(cash).minus(accrued);
    const unitsBefore = unitsOut;
    const nps = perShare(nav.div(unitsBefore));

    // 5. Dealing.
    const todays = byDate.get(date) ?? [];
    let subsAmt = ZERO;
    let redUnits = ZERO;
    for (const { order } of todays) {
      if (order.type === "subscription") subsAmt = subsAmt.plus(order.amount ?? 0);
      else redUnits = redUnits.plus(order.units ?? 0);
    }
    const decision = swingPrice(nps, subsAmt.minus(cents(redUnits.mul(nps))), nav, swing);
    const cashBefore = cash;
    let issued = ZERO;
    let redeemed = ZERO;
    let subsCash = ZERO;
    let redCash = ZERO;
    for (const { order, late } of todays) {
      let u: D;
      let c: D;
      if (order.type === "subscription") {
        c = new Dec(order.amount ?? 0);
        u = unitsDp(c.div(decision.price));
        issued = issued.plus(u);
        subsCash = subsCash.plus(c);
      } else {
        u = new Dec(order.units ?? 0);
        if (u.gt(unitsOut.minus(redeemed))) throw new Error(`order ${order.id}: redeems more units than are outstanding`);
        c = cents(u.mul(decision.price));
        redeemed = redeemed.plus(u);
        redCash = redCash.plus(c);
        u = u.neg();
        c = c.neg();
      }
      deals.push({
        orderId: order.id,
        investor: order.investor,
        type: order.type,
        receivedAt: order.receivedAt,
        dealingDate: date,
        price: decision.price.toFixed(4),
        units: u.toFixed(3),
        cash: c.toFixed(2),
        late,
      });
    }
    cash = cash.plus(subsCash).minus(redCash);
    unitsOut = unitsOut.plus(issued).minus(redeemed);
    const navAfter = nav.plus(subsCash).minus(redCash);

    // 6. Month-end expense payment.
    const monthEnd = i + 1 < dates.length && dates[i + 1].slice(0, 7) !== date.slice(0, 7);
    const paid = monthEnd ? accrued : ZERO;
    const accruedAtStrike = accrued;
    cash = cash.minus(paid);
    accrued = accrued.minus(paid);

    rows.push({
      date,
      days,
      holdings,
      equities: cents(equities).toFixed(2),
      treasuries: cents(treasuries).toFixed(2),
      assetsAtMarket: assets.toFixed(2),
      accruedIncome: incomeC.toFixed(2),
      couponsReceived: coupons.toFixed(2),
      cash: cashBefore.toFixed(2),
      managementFee: mgmt.toFixed(2),
      adminFee: adm.toFixed(2),
      accruedExpenses: accruedAtStrike.toFixed(2),
      nav: nav.toFixed(2),
      unitsBefore: unitsBefore.toFixed(3),
      navPerShare: nps.toFixed(4),
      dealingPrice: decision.price.toFixed(4),
      swung: decision.swung,
      netFlowRatio: decision.netFlowRatio.toDecimalPlaces(6).toString(),
      subscriptions: subsCash.toFixed(2),
      redemptions: redCash.toFixed(2),
      unitsIssued: issued.toFixed(3),
      unitsRedeemed: redeemed.toFixed(3),
      unitsAfter: unitsOut.toFixed(3),
      navAfterDealing: navAfter.toFixed(2),
      expensesPaid: paid.toFixed(2),
      cashAfter: cash.toFixed(2),
    });
    prevNav = navAfter;
    prevDate = date;
  });
  return { rows, deals, pending };
}
