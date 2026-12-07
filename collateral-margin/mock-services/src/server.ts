/**
 * MockRepos collateral-margin: copied from yield-curve (itself fx-forwards' / sigma-moves' copy) unchanged
 * apart from the default port (50076).
 *
 * The mock gRPC server: Security.Search and Price.Search on one port, as
 * the broker serves every service on one endpoint. The service definitions
 * and message classes are @fintekkers/ledger-models' generated code
 * (shared/ledger.ts); data/ is loaded into memory at startup. Plaintext,
 * no auth, loopback only.
 *
 *   MOCK_GRPC_ADDR  where to listen (default 127.0.0.1:50076)
 *   MOCK_DATA_DIR   the recorded data (default ../../data)
 */
import "../../shared/offline-guard.mjs";
import * as grpc from "@grpc/grpc-js";
import { fileURLToPath } from "node:url";
import { PriceService, SecurityService } from "../../shared/ledger";
import { MockError, priceSearch, securitySearch } from "./services";
import { DATA_DIR, loadStore, type Store } from "./store";

export const DEFAULT_ADDR = "127.0.0.1:50076";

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
      const code = e instanceof MockError ? e.code : grpc.status.INTERNAL;
      const details = e instanceof Error ? e.message : String(e);
      console.warn(`[mock] ${rpc}: ${grpc.status[code]} ${details}`);
      // grpc-js ends a server stream with a status on an "error" event.
      call.emit("error", Object.assign(new Error(details), { code, details }));
    }
  };
}

export async function startServer(
  addr = process.env.MOCK_GRPC_ADDR ?? DEFAULT_ADDR,
  store: Store = loadStore()
): Promise<{ server: grpc.Server; port: number }> {
  const server = new grpc.Server();
  // Only Search is implemented; grpc-js answers UNIMPLEMENTED for the rest.
  server.addService(SecurityService as grpc.ServiceDefinition, {
    search: streaming(store, "Security.Search", securitySearch),
  });
  server.addService(PriceService as grpc.ServiceDefinition, {
    search: streaming(store, "Price.Search", priceSearch),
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
  console.log(
    `[mock] gRPC on ${addr.replace(/:\d+$/, "")}:${port}: ${
      store.securities.length
    } securities, ${store.prices.length} prices from ${DATA_DIR}`
  );
}
