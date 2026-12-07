/**
 * The page's gRPC calls, one small promise wrapper per RPC (after
 * risk-limits/web/src/lib/server/grpc.ts). Every client dials
 * MOCK_GRPC_ADDR (default 127.0.0.1:50077) in plaintext: the mock gRPC
 * server, which serves Security, Price, Portfolio, Transaction and Position
 * on one port as the broker does on the live site. There is no API key.
 *
 * The address is read on every call (not on import), so a test can start a
 * mock on port 0 and point the page at it; scripts/record.ts passes the live
 * services' addresses explicitly.
 */
import * as grpc from "@grpc/grpc-js";
import {
  PortfolioClient,
  PositionClient,
  PriceClient,
  SecurityClient,
  TransactionClient,
  type CreateTransactionRequestProto,
  type CreateTransactionResponseProto,
  type QueryPortfolioRequestProto,
  type QueryPortfolioResponseProto,
  type QueryPositionRequestProto,
  type QueryPositionResponseProto,
  type QueryPriceRequestProto,
  type QueryPriceResponseProto,
  type QuerySecurityRequestProto,
  type QuerySecurityResponseProto,
  type QueryTransactionRequestProto,
  type QueryTransactionResponseProto,
} from "../../../../shared/ledger";

export const DEFAULT_GRPC_ADDR = "127.0.0.1:50077";

export function grpcAddr(): string {
  return process.env.MOCK_GRPC_ADDR ?? DEFAULT_GRPC_ADDR;
}

const insecure = () => grpc.credentials.createInsecure();

/** Every streamed response, in order; a stream error rejects. */
function collect<T>(stream: grpc.ClientReadableStream<T>, close: () => void): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const out: T[] = [];
    stream.on("data", (r: T) => out.push(r));
    stream.on("end", () => {
      close();
      resolve(out);
    });
    stream.on("error", (e) => {
      close();
      reject(e);
    });
  });
}

/** Security.Search: the streamed responses. */
export function searchSecurities(
  request: QuerySecurityRequestProto,
  addr = grpcAddr()
): Promise<QuerySecurityResponseProto[]> {
  const client = new SecurityClient(addr, insecure());
  return collect<QuerySecurityResponseProto>(client.search(request), () => client.close());
}

/** Price.Search: the streamed responses. */
export function searchPrices(request: QueryPriceRequestProto, addr = grpcAddr()): Promise<QueryPriceResponseProto[]> {
  const client = new PriceClient(addr, insecure());
  return collect<QueryPriceResponseProto>(client.search(request), () => client.close());
}

/** Portfolio.Search: the streamed responses. */
export function searchPortfolios(
  request: QueryPortfolioRequestProto,
  addr = grpcAddr()
): Promise<QueryPortfolioResponseProto[]> {
  const client = new PortfolioClient(addr, insecure());
  return collect<QueryPortfolioResponseProto>(client.search(request), () => client.close());
}

/** Transaction.Search: the streamed responses. */
export function searchTransactions(
  request: QueryTransactionRequestProto,
  addr = grpcAddr()
): Promise<QueryTransactionResponseProto[]> {
  const client = new TransactionClient(addr, insecure());
  return collect<QueryTransactionResponseProto>(client.search(request), () => client.close());
}

/** Position.Search: the streamed responses. */
export function searchPositions(
  request: QueryPositionRequestProto,
  addr = grpcAddr()
): Promise<QueryPositionResponseProto[]> {
  const client = new PositionClient(addr, insecure());
  return collect<QueryPositionResponseProto>(client.search(request), () => client.close());
}

/** Transaction.CreateOrUpdate (unary). */
export function createTransaction(
  request: CreateTransactionRequestProto,
  addr = grpcAddr()
): Promise<CreateTransactionResponseProto> {
  const client = new TransactionClient(addr, insecure());
  return new Promise((resolve, reject) =>
    client.createOrUpdate(request, (err: grpc.ServiceError | null, res: CreateTransactionResponseProto) => {
      client.close();
      if (err) reject(err);
      else resolve(res);
    })
  );
}
