/**
 * MockRepos: replaces ui-service's src/lib/grpc-auth.ts (broker auth,
 * API-key sessions, tenant header) with the one thing the page's clients
 * need from it: getServiceConnection(), here pointing every client at the
 * mock gRPC server in plaintext. The key argument is accepted and ignored;
 * nothing is sent with it.
 *
 * It also points ledger-models' own wrapper clients (the SecurityService
 * class cpi.ts uses) at the mock: they resolve their address from
 * BROKER_HOST, so it is set here to the same address. Without this they
 * would default to localhost:8082.
 *
 *   MOCK_GRPC_ADDR  the mock gRPC server (default 127.0.0.1:50053)
 */
import grpc from "@grpc/grpc-js";

export const GRPC_ADDR = process.env.MOCK_GRPC_ADDR ?? "127.0.0.1:50053";
process.env.BROKER_HOST = GRPC_ADDR;

export function getServiceConnection(_apiKey?: string): {
  url: string;
  credentials: grpc.ChannelCredentials;
  interceptors: grpc.Interceptor[];
  clientOptions: Record<string, unknown>;
} {
  return {
    url: GRPC_ADDR,
    credentials: grpc.credentials.createInsecure(),
    interceptors: [],
    clientOptions: {},
  };
}
