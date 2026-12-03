/**
 * MockRepos: ui-service's src/lib/security.ts trimmed to the CUSIP lookup
 * /free/tips makes (FetchSecurityProtoByCusip and the identifier search
 * under it), verbatim apart from the imports: ledger-models loads through
 * "$ledger" (shared/ledger.ts), and getServiceConnection is the mock's
 * (./grpc-auth.ts: plaintext to the mock gRPC server, no key). The rest of
 * the module (the security universe, issuer names, FetchSecurity) is not
 * used by the page and was removed.
 */
import {
  FieldProto,
  Identifier,
  IdentifierProto,
  IdentifierTypeProto,
  PositionFilter,
  QuerySecurityRequestProto,
  SecurityClient,
  ZonedDateTime,
  stampOwn,
  type SecurityProto,
} from "$ledger";
import { getServiceConnection } from "$lib/grpc-auth";

/**
 * The raw SecurityProto for one CUSIP, as the calculators send it to
 * valuation-service. Throws when no security matches.
 */
export async function FetchSecurityProtoByCusip(
  cusip: string,
  apiKey?: string
): Promise<SecurityProto> {
  const results = await searchByIdentifier(
    IdentifierTypeProto.CUSIP,
    cusip,
    apiKey
  );
  if (results.length === 0) {
    throw new Error(`No security found for CUSIP: ${cusip}`);
  }
  return results[0];
}

/**
 * US-334: the raw SecurityProto for one identifier of any type (e.g. the
 * EXCH_TICKER "SPY"). Throws, naming the type, when no security matches.
 */
export async function FetchSecurityProtoByIdentifier(
  type: IdentifierTypeProto,
  value: string,
  apiKey?: string
): Promise<SecurityProto> {
  const results = await searchByIdentifier(type, value, apiKey);
  if (results.length === 0) {
    const typeName =
      Object.entries(IdentifierTypeProto).find(([, v]) => v === type)?.[0] ??
      String(type);
    throw new Error(`No security found for ${typeName}: ${value}`);
  }
  return results[0];
}

async function searchByIdentifier(
  type: IdentifierTypeProto,
  value: string,
  apiKey?: string
): Promise<SecurityProto[]> {
  const filter = new PositionFilter();
  const identifierProto = new IdentifierProto()
    .setIdentifierType(type)
    .setIdentifierValue(value.trim());
  filter.addObjectFilter(
    FieldProto.IDENTIFIER,
    new Identifier(identifierProto)
  );

  const conn = getServiceConnection(apiKey);
  const client = new SecurityClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  const searchRequest = new QuerySecurityRequestProto();
  stampOwn(searchRequest);
  searchRequest.setAsOf(ZonedDateTime.now().toProto());
  searchRequest.setSearchSecurityInput(filter.toProto());

  return new Promise<SecurityProto[]>((resolve, reject) => {
    const list: SecurityProto[] = [];
    const stream = client.search(searchRequest);
    stream.on("data", (response: any) => {
      response
        .getSecurityResponseList()
        .forEach((proto: any) => list.push(proto));
    });
    stream.on("end", () => resolve(list));
    stream.on("error", (err: any) => reject(err));
  });
}
