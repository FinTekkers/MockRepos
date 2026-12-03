/**
 * The mock gRPC server: Security.Search, SecurityMetric.Search and
 * SecurityMetric.GetLatest on one port, as the broker serves every service
 * on one endpoint. The service definitions and message classes are
 * @fintekkers/ledger-models' generated code (shared/ledger.ts); data/ is
 * loaded into memory at startup. Plaintext, no auth, loopback only.
 *
 *   MOCK_GRPC_ADDR  where to listen (default 127.0.0.1:50054)
 *   MOCK_DATA_DIR   the recorded data (default ../../data)
 */
import "../../shared/offline-guard.mjs";
import * as grpc from "@grpc/grpc-js";
import { fileURLToPath } from "node:url";
import { SecurityMetricGrpcService, SecurityService } from "../../shared/ledger";
import { MockError, metricGetLatest, metricSearch, securitySearch } from "./services";
import { DATA_DIR, loadStore, type Store } from "./store";

export const DEFAULT_ADDR = "127.0.0.1:50054";

function toServiceError(rpc: string, e: unknown): grpc.ServiceError {
  const code = e instanceof MockError ? e.code : grpc.status.INTERNAL;
  const details = e instanceof Error ? e.message : String(e);
  console.warn(`[mock] ${rpc}: ${grpc.status[code]} ${details}`);
  return Object.assign(new Error(details), {
    code,
    details,
    metadata: new grpc.Metadata(),
  });
}

/** A server-streaming handler: each response, then end; or the error. */
function streaming<Req, Res>(
  store: Store,
  rpc: string,
  search: (store: Store, request: Req) => Res[]
) {
  return (call: grpc.ServerWritableStream<Req, Res>) => {
    try {
      for (const response of search(store, call.request)) call.write(response);
      call.end();
    } catch (e) {
      // grpc-js ends a server stream with a status on an "error" event.
      call.emit("error", toServiceError(rpc, e));
    }
  };
}

/** A unary handler: the response, or the error. */
function unary<Req, Res>(
  store: Store,
  rpc: string,
  handle: (store: Store, request: Req) => Res
) {
  return (
    call: grpc.ServerUnaryCall<Req, Res>,
    callback: grpc.sendUnaryData<Res>
  ) => {
    try {
      callback(null, handle(store, call.request));
    } catch (e) {
      callback(toServiceError(rpc, e));
    }
  };
}

export async function startServer(
  addr = process.env.MOCK_GRPC_ADDR ?? DEFAULT_ADDR,
  store: Store = loadStore()
): Promise<{ server: grpc.Server; port: number }> {
  const server = new grpc.Server();
  // Only these RPCs are implemented; grpc-js answers UNIMPLEMENTED for the
  // rest (Security.CreateOrUpdate, SecurityMetric.CreateOrUpdate, …).
  server.addService(SecurityService as grpc.ServiceDefinition, {
    search: streaming(store, "Security.Search", securitySearch),
  });
  server.addService(SecurityMetricGrpcService as grpc.ServiceDefinition, {
    search: streaming(store, "SecurityMetric.Search", metricSearch),
    getLatest: unary(store, "SecurityMetric.GetLatest", metricGetLatest),
  });
  const port = await new Promise<number>((resolve, reject) =>
    server.bindAsync(addr, grpc.ServerCredentials.createInsecure(), (e, p) =>
      e ? reject(e) : resolve(p)
    )
  );
  return { server, port };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const store = loadStore();
  const addr = process.env.MOCK_GRPC_ADDR ?? DEFAULT_ADDR;
  const { port } = await startServer(addr, store);
  const points = [...store.series.values()].reduce((n, s) => n + s.length, 0);
  console.log(
    `[mock] gRPC on ${addr.replace(/:\d+$/, "")}:${port}: ${
      store.securities.length
    } securities, ${store.series.size} metric series (${points} points) from ${DATA_DIR}`
  );
}
