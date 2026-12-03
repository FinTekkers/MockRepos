/**
 * US-354: the seed for the one security /free/corporate-bond/crwv-2030
 * values, the CoreWeave 9.25% 2030 notes, ISIN USU2069EAA83.
 *
 * MockRepos: ui-service's scripts/lib/seed-crwv-2030.ts, kept as the test
 * fixture the page's tests import (crwvSecurityProto). Trimmed to that
 * function: the seed run itself (main, seedAction, the ledger writes) is not
 * part of the page. Imports load ledger-models through "$ledger"
 * (shared/ledger.ts); the function is verbatim.
 */
import {
  BondDetailsProto,
  CouponFrequencyProto,
  CouponTypeProto,
  DayCountConventionProto,
  IdentifierProto,
  IdentifierTypeProto,
  LocalDateProto,
  ProductTypeProto,
  SecurityProto,
  UUID,
  ZonedDateTime,
  stampOwn,
} from "$ledger";
import { toDecimalProto } from "$lib/decimal";
import { CRWV_ISIN } from "$lib/free/corporateBond";

export { CRWV_ISIN };

function localDate(year: number, month: number, day: number): LocalDateProto {
  return new LocalDateProto().setYear(year).setMonth(month).setDay(day);
}

/**
 * The CRWV security as the seed writes it; a new UUID unless given one. `usd`
 * is the ledger's USD cash security, its settlement currency (the ledger
 * rejects a bond without one).
 */
export function crwvSecurityProto(
  uuid?: UUID,
  usd?: SecurityProto
): SecurityProto {
  const bond = new BondDetailsProto()
    .setCouponRate(toDecimalProto("9.25"))
    .setCouponType(CouponTypeProto.FIXED)
    .setCouponFrequency(CouponFrequencyProto.SEMIANNUALLY)
    .setIssueDate(localDate(2025, 5, 27))
    .setDatedDate(localDate(2025, 5, 27))
    .setMaturityDate(localDate(2030, 6, 1))
    .setFaceValue(toDecimalProto("1000"))
    .setDayCount(DayCountConventionProto.THIRTY_360_US);
  const security = new SecurityProto()
    .setProductType(ProductTypeProto.CORP_BOND)
    .setAssetClass("CREDIT")
    .setIssuerName("CoreWeave, Inc.")
    .setDescription("CoreWeave 9.25% Senior Notes due 2030")
    .setIdentifiersList([
      new IdentifierProto()
        .setIdentifierType(IdentifierTypeProto.ISIN)
        .setIdentifierValue(CRWV_ISIN),
    ])
    .setBondDetails(bond);
  if (usd) security.setSettlementCurrency(usd);
  stampOwn(security);
  security.setUuid((uuid ?? UUID.random()).toUUIDProto());
  security.setAsOf(ZonedDateTime.now().toProto());
  return security;
}
