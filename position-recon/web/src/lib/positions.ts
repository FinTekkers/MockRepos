/**
 * searchPositions: one Position.Search, every streamed response's
 * positions in order, as Position wrappers; a stream error rejects. The
 * same client as soma/'s web/src/lib/positions.ts (ui-service's, trimmed),
 * dialling the mock gRPC server (MOCK_GRPC_ADDR, default 127.0.0.1:50060)
 * in plaintext with no API key.
 */
import * as grpc from "@grpc/grpc-js";
import {
  Position,
  PositionClient,
  type PositionT,
  type QueryPositionRequestProtoT,
  type QueryPositionResponseProtoT,
} from "../../../shared/ledger";

/** The mock gRPC server, serving Position as the broker does. */
export const GRPC_ADDR = process.env.MOCK_GRPC_ADDR ?? "127.0.0.1:50060";

const GRPC_MAX_MB = 64;
const CLIENT_OPTIONS = {
  "grpc.max_receive_message_length": GRPC_MAX_MB * 1024 * 1024,
  "grpc.max_send_message_length": GRPC_MAX_MB * 1024 * 1024,
};

export function searchPositions(
  request: QueryPositionRequestProtoT
): Promise<PositionT[]> {
  const client = new PositionClient(
    GRPC_ADDR,
    grpc.credentials.createInsecure(),
    CLIENT_OPTIONS
  );
  const listPositions: PositionT[] = [];
  const stream = client.search(request);
  return new Promise<PositionT[]>((resolve, reject) => {
    stream.on("data", (response: QueryPositionResponseProtoT) => {
      response
        .getPositionsList()
        .forEach((p) => listPositions.push(new Position(p)));
    });
    stream.on("end", () => {
      client.close();
      resolve(listPositions);
    });
    stream.on("error", (err) => {
      client.close();
      reject(err);
    });
  });
}
