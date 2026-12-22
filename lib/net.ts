import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import { env } from "./env";

const blocked = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(address, prefix, "ipv4");

// Only global unicast (2000::/3) is reachable over IPv6, minus the ranges that tunnel to IPv4.
const globalV6 = new net.BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const tunnelV6 = new net.BlockList();
tunnelV6.addSubnet("2002::", 16, "ipv6");
tunnelV6.addSubnet("2001::", 32, "ipv6");

export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return !blocked.check(ip, "ipv4");
  if (net.isIPv6(ip)) return globalV6.check(ip, "ipv6") && !tunnelV6.check(ip, "ipv6");
  return false;
}

const PRIVATE = "That address points to a private network. Set ALLOW_PRIVATE_URLS=true to allow it.";

type Options = { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string; maxBytes?: number; timeoutMs?: number; redirects?: number };

/**
 * HTTP client for addresses that users type in. The address check runs inside the socket's own DNS lookup,
 * so a hostname can't pass the check and then resolve somewhere else for the connection.
 */
export function safeRequest(input: string, options: Options = {}): Promise<{ status: number; body: string }> {
  const { method = "GET", headers = {}, body, maxBytes = 10_000_000, timeoutMs = 10_000, redirects = 4 } = options;
  return new Promise((resolve, reject) => {
    const url = new URL(input);
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Use a link that starts with https://.");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (!env.allowPrivateUrls && net.isIP(host) && !isPublicAddress(host)) throw new Error(PRIVATE);

    const lookup: net.LookupFunction = (hostname, opts, callback) => {
      dns.lookup(hostname, { ...opts, all: true }, (error, found) => {
        if (error) return callback(error, "");
        if (!found.length) return callback(new Error("Address not found."), "");
        if (!env.allowPrivateUrls && found.some((a) => !isPublicAddress(a.address))) return callback(new Error(PRIVATE), "");
        if (opts.all) return callback(null, found);
        callback(null, found[0]!.address, found[0]!.family);
      });
    };

    const req = (url.protocol === "https:" ? https : http).request(
      url,
      { method, headers: { "User-Agent": "Daymark", ...headers }, lookup, signal: AbortSignal.timeout(timeoutMs), agent: false },
      (res) => {
        const status = res.statusCode ?? 0;
        if (method === "GET" && status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          if (redirects <= 0) return reject(new Error("Too many redirects."));
          return resolve(
            Promise.resolve().then(() => safeRequest(new URL(res.headers.location!, url).href, { ...options, redirects: redirects - 1 })),
          );
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) req.destroy(new Error("The response was too large."));
          else chunks.push(chunk);
        });
        res.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}
