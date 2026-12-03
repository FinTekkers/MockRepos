/**
 * MockRepos: ui-service's src/lib/grpc-auth.ts cut down to the one
 * function the page uses, getServiceConnection, with no API key. ui-service
 * dials the broker (BROKER_HOST) with the key, a tenant header and TLS; here
 * every client dials the mock gRPC server (MOCK_GRPC_ADDR, default
 * 127.0.0.1:50054) in plaintext, with no interceptors. Register, Login and
 * the cookie helpers are left out.
 */
import * as grpc from "@grpc/grpc-js";

/** The mock gRPC server, serving Security and SecurityMetric as the broker
 * does. Read at call time, so a test can point it at a server on port 0. */
export function grpcAddr(): string {
  return process.env.MOCK_GRPC_ADDR ?? "127.0.0.1:50054";
}

/** grpc-auth's message limits (64 MB each way). */
const MAX_MESSAGE = 64 * 1024 * 1024;

export function getServiceConnection(): {
  url: string;
  credentials: grpc.ChannelCredentials;
  interceptors: grpc.Interceptor[];
  clientOptions: grpc.ClientOptions;
} {
  return {
    url: grpcAddr(),
    credentials: grpc.credentials.createInsecure(),
    interceptors: [],
    clientOptions: {
      "grpc.max_receive_message_length": MAX_MESSAGE,
      "grpc.max_send_message_length": MAX_MESSAGE,
    },
  };
}
