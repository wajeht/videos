import crypto from "node:crypto";
import { BlockList, isIP } from "node:net";

import type { Context } from "hono";

import type { Configuration } from "../config.js";

function normalizedAddress(address: string): string | null {
  const family = isIP(address);
  if (!family || address.includes("%")) return null;
  if (family === 4) return address;
  // URL canonicalizes IPv6. Bun's SocketAddress returns its input unchanged.
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/.exec(canonical);
  if (!mapped) return canonical;
  const high = Number.parseInt(mapped[1]!, 16);
  const low = Number.parseInt(mapped[2]!, 16);
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
}

function trustedProxyList(proxies: string[]): BlockList {
  const trusted = new BlockList();
  for (const proxy of proxies) {
    const [address, prefix] = proxy.split("/");
    const family = isIP(address!) === 4 ? "ipv4" : "ipv6";
    if (prefix === undefined) trusted.addAddress(address!, family);
    else trusted.addSubnet(address!, Number(prefix), family);
  }
  return trusted;
}

function clientAddress(c: Context, configuration: Configuration): string {
  // Bun.serve passes the server to app.fetch, and Hono exposes it as the environment.
  const server: Partial<Bun.Server<undefined>> | undefined = c.env;
  const rawPeer = server?.requestIP?.(c.req.raw)?.address;
  const peer = rawPeer ? normalizedAddress(rawPeer) : null;
  // Requests without a network transport share one bucket and never trust headers.
  if (!peer) return "unknown";
  const forwarded = c.req.header("x-forwarded-for");
  if (!forwarded || !configuration.auth.trustedProxies.length) return peer;

  const trusted = trustedProxyList(configuration.auth.trustedProxies);
  let current = peer;
  for (const rawAddress of forwarded.split(",").reverse()) {
    if (!trusted.check(current, isIP(current) === 4 ? "ipv4" : "ipv6")) break;
    const address = normalizedAddress(rawAddress.trim());
    if (!address) break;
    current = address;
  }
  return current;
}

export function clientKey(c: Context, configuration: Configuration): string {
  return crypto
    .createHmac("sha256", configuration.auth.sessionSecret)
    .update(clientAddress(c, configuration))
    .digest("hex");
}
