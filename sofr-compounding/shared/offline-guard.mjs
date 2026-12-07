// Offline guard: makes any network use beyond loopback fail loudly.
//
// Loaded into every process this project starts: `npm run dev` / `start`
// (node --import, scripts/dev.mjs), `npm test` (vitest setupFiles) and the
// mock server. Only 127.0.0.0/8, ::1 and "localhost" may be reached; that
// is the mock gRPC server and the web app talking to each other. Anything
// else (a DNS lookup, a socket, fetch) throws OfflineViolation.
//
// It patches the lowest common points: net.Socket#connect (which http,
// https, http2, tls and grpc-js all go through), dns lookups and
// resolvers, and globalThis.fetch. scripts/record.ts, the one script meant
// to talk to live services, does not load it (and only ever dials the
// loopback addresses of the services on the FinTekkers box anyway).
import dns from "node:dns";
import net from "node:net";

const FLAG = Symbol.for("fintekkers.mockrepos.offlineGuard");

export class OfflineViolation extends Error {
  constructor(what) {
    super(
      `Offline guard: blocked ${what}. This project must not use the network at run or test time; only loopback (127.0.0.1, ::1, localhost) is allowed.`
    );
    this.name = "OfflineViolation";
  }
}

export function isLoopback(host) {
  if (host === undefined || host === null || host === "") return true; // Node defaults to localhost
  const h = String(host).replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (h === "::1" || h === "0:0:0:0:0:0:0:1") return true;
  if (/^::ffff:127\./.test(h)) return true;
  return net.isIPv4(h) && h.startsWith("127.");
}

function install() {
  if (globalThis[FLAG]) return;
  globalThis[FLAG] = true;

  // Sockets: net.connect, http(s).request, http2.connect, tls, grpc-js.
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    let opts = args[0];
    if (Array.isArray(opts)) opts = opts[0]; // internal normalized form
    let host;
    if (opts && typeof opts === "object") {
      if (opts.path) return connect.apply(this, args); // unix socket / pipe
      host = opts.host ?? opts.hostname;
    } else if (typeof opts === "string" && !/^\d+$/.test(opts)) {
      return connect.apply(this, args); // unix socket path
    } else {
      host = typeof args[1] === "string" ? args[1] : undefined;
    }
    if (!isLoopback(host)) throw new OfflineViolation(`a connection to ${host}`);
    return connect.apply(this, args);
  };

  // DNS: lookup (callback and promise forms) and every resolver.
  const lookup = dns.lookup;
  dns.lookup = function (hostname, ...rest) {
    if (!isLoopback(hostname)) throw new OfflineViolation(`a DNS lookup of ${hostname}`);
    return lookup.call(this, hostname, ...rest);
  };
  const plookup = dns.promises.lookup;
  dns.promises.lookup = function (hostname, ...rest) {
    if (!isLoopback(hostname)) {
      return Promise.reject(new OfflineViolation(`a DNS lookup of ${hostname}`));
    }
    return plookup.call(this, hostname, ...rest);
  };
  for (const target of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) {
    for (const name of Object.keys(target)) {
      if (!/^resolve/.test(name) || typeof target[name] !== "function") continue;
      target[name] = function (hostname) {
        throw new OfflineViolation(`a DNS ${name} of ${hostname}`);
      };
    }
  }

  // fetch (undici dials through its own pooled sockets; check up front).
  if (typeof globalThis.fetch === "function") {
    const realFetch = globalThis.fetch;
    globalThis.fetch = function (input, init) {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (!isLoopback(url.hostname)) {
        return Promise.reject(new OfflineViolation(`fetch(${url.href})`));
      }
      return realFetch.call(this, input, init);
    };
  }
}

install();
