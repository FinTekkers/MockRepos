/**
 * The page's server load: the two market inputs the pricer defaults to,
 * read from data/market-defaults.json. Both lines were copied verbatim from
 * recorded FinTekkers data in other MockRepos projects (see the file's
 * `source` fields and the README): the latest SPY close
 * (var-calculator) and the latest SOFR fixing (fx-forwards). Everything
 * else on the page (strike, expiry, volatility, dividend yield) is a user
 * input with an illustrative default.
 *
 * Extend here: read the spot and the fixing live over gRPC (Price.Search,
 * as var-calculator and fx-forwards do), or a vol from realized-vol.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { sofrToContinuous } from "../options/bs";

export const DATA_DIR =
  process.env.MOCK_DATA_DIR ??
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "data");

export interface MarketDefaults {
  spot: { ticker: string; asOf: string; price: number; source: string };
  sofr: { asOf: string; percent: number; continuous: number; source: string };
}

export function loadDefaults(dir = DATA_DIR): MarketDefaults {
  const raw = JSON.parse(readFileSync(join(dir, "market-defaults.json"), "utf8"));
  const percent = Number(raw.rate.line.price);
  return {
    spot: {
      ticker: raw.spot.ticker,
      asOf: raw.spot.line.asOf.slice(0, 10),
      price: Number(raw.spot.line.price),
      source: raw.spot.source,
    },
    sofr: {
      asOf: raw.rate.line.asOf.slice(0, 10),
      percent,
      continuous: sofrToContinuous(percent),
      source: raw.rate.source,
    },
  };
}
