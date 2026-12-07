/**
 * The page's gRPC calls, one small promise wrapper per RPC. Every client
 * dials MOCK_GRPC_ADDR (default 127.0.0.1:50059) in plaintext: the mock
 * gRPC server, which serves Position, Security, Price and Valuation on one
 * port as the broker does on the live site. There is no API key.
 *
 * The address is read on every call (not on import), so a test can start a
 * mock on port 0 and point the page at it, and scripts/record.ts can point
 * the same code at its recording proxy.
 */
import * as grpc from "@grpc/grpc-js";
import {
  PositionClient,
  PriceClient,
  SecurityClient,
  ValuationClient,
  type PositionProto,
  type QueryPositionRequestProto,
  type QueryPositionResponseProto,
  type QueryPriceRequestProto,
  type QueryPriceResponseProto,
  type QuerySecurityRequestProto,
  type QuerySecurityResponseProto,
  type ValuationRequestProto,
  type ValuationResponseProto,
} from "../../../../shared/ledger";

export const DEFAULT_GRPC_ADDR = "127.0.0.1:50059";

export function grpcAddr(): string {
  return process.env.MOCK_GRPC_ADDR ?? DEFAULT_GRPC_ADDR;
}

const OPTIONS = {
  "grpc.max_receive_message_length": 64 * 1024 * 1024,
  "grpc.max_send_message_length": 64 * 1024 * 1024,
};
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

/** Position.Search: every position of every response. */
export async function searchPositions(request: QueryPositionRequestProto): Promise<PositionProto[]> {
  const client = new PositionClient(grpcAddr(), insecure(), OPTIONS);
  const responses = await collect<QueryPositionResponseProto>(client.search(request), () =>
    client.close()
  );
  return responses.flatMap((r) => r.getPositionsList());
}

/** Security.Search: the streamed responses. */
export function searchSecurities(
  request: QuerySecurityRequestProto
): Promise<QuerySecurityResponseProto[]> {
  const client = new SecurityClient(grpcAddr(), insecure(), OPTIONS);
  return collect<QuerySecurityResponseProto>(client.search(request), () => client.close());
}

/** Price.Search: the streamed responses. */
export function searchPrices(request: QueryPriceRequestProto): Promise<QueryPriceResponseProto[]> {
  const client = new PriceClient(grpcAddr(), insecure(), OPTIONS);
  return collect<QueryPriceResponseProto>(client.search(request), () => client.close());
}

/** Valuation.RunValuation (unary). */
export function runValuation(request: ValuationRequestProto): Promise<ValuationResponseProto> {
  const client = new ValuationClient(grpcAddr(), insecure(), OPTIONS);
  return new Promise((resolve, reject) =>
    client.runValuation(request, (err: grpc.ServiceError | null, res: ValuationResponseProto) => {
      client.close();
      if (err) reject(err);
      else resolve(res);
    })
  );
}
