/**
 * MockRepos: ui-service's src/lib/security.ts cut down to the one function
 * the page uses, FetchSecurityProtoByIdentifier, and its searchByIdentifier.
 * Changes: no `apiKey` parameter (getServiceConnection() dials the mock
 * server, $lib/grpc-auth), and ledger-models comes through
 * shared/ledger.ts. The request and the stream handling are unchanged,
 * except that the client is closed when the stream ends.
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
  type QuerySecurityRequestProtoT,
  type SecurityProtoT,
} from "../../../shared/ledger";
import { getServiceConnection } from "$lib/grpc-auth";

type IdentifierType =
  (typeof IdentifierTypeProto)[keyof typeof IdentifierTypeProto];

/**
 * US-334: the raw SecurityProto for one identifier of any type (e.g. the
 * EXCH_TICKER "SPY"). Throws, naming the type, when no security matches.
 */
export async function FetchSecurityProtoByIdentifier(
  type: IdentifierType,
  value: string
): Promise<SecurityProtoT> {
  const results = await searchByIdentifier(type, value);
  if (results.length === 0) {
    const typeName =
      Object.entries(IdentifierTypeProto).find(([, v]) => v === type)?.[0] ??
      String(type);
    throw new Error(`No security found for ${typeName}: ${value}`);
  }
  return results[0];
}

/** The request searchByIdentifier sends; exported for scripts/record.ts. */
export function identifierSearchRequest(
  type: IdentifierType,
  value: string
): QuerySecurityRequestProtoT {
  const filter = new PositionFilter();
  const identifierProto = new IdentifierProto()
    .setIdentifierType(type)
    .setIdentifierValue(value.trim());
  filter.addObjectFilter(
    FieldProto.IDENTIFIER,
    new Identifier(identifierProto)
  );
  const searchRequest = new QuerySecurityRequestProto();
  stampOwn(searchRequest);
  searchRequest.setAsOf(ZonedDateTime.now().toProto());
  searchRequest.setSearchSecurityInput(filter.toProto());
  return searchRequest;
}

async function searchByIdentifier(
  type: IdentifierType,
  value: string
): Promise<SecurityProtoT[]> {
  const conn = getServiceConnection();
  const client = new SecurityClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  const searchRequest = identifierSearchRequest(type, value);

  return new Promise<SecurityProtoT[]>((resolve, reject) => {
    const list: SecurityProtoT[] = [];
    const stream = client.search(searchRequest);
    stream.on("data", (response: any) => {
      response
        .getSecurityResponseList()
        .forEach((proto: any) => list.push(proto));
    });
    stream.on("end", () => {
      client.close();
      resolve(list);
    });
    stream.on("error", (err: any) => {
      client.close();
      reject(err);
    });
  });
}
