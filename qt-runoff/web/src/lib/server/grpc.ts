/**
 * The page's gRPC calls, one small promise wrapper per RPC. Every client
 * dials MOCK_GRPC_ADDR (default 127.0.0.1:50074) in plaintext: the mock
 * gRPC server, which serves Position and Security on one port as the
 * broker does on the live site. There is no API key.
 *
 * The address is read on every call (not on import), so a test can start a
 * mock on port 0 and point the page at it, and scripts/record.ts can point
 * the same code at its recording proxy.
 */
import * as grpc from "@grpc/grpc-js";
import {
  PositionClient,
  SecurityClient,
  type PositionProto,
  type QueryPositionRequestProto,
  type QueryPositionResponseProto,
  type QuerySecurityRequestProto,
  type QuerySecurityResponseProto,
} from "../../../../shared/ledger";

export const DEFAULT_GRPC_ADDR = "127.0.0.1:50074";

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
