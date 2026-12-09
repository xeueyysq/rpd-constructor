import type { Request, RequestHandler } from "express";
import { BlockList, isIP } from "node:net";
import { Forbidden } from "../app/utils/Errors.ts";

const defaultNetworks = "10.200.0.0/16,10.202.0.0/16";
const internalAccessMessage = "Операция доступна только из университетской сети";

function parseNetworks(value: string, name: string) {
  const networks = value.split(",").map((entry) => entry.trim()).filter(Boolean);
  const addresses = new BlockList();
  for (const network of networks) {
    const [address, prefix, extra] = network.split("/");
    const family = isIP(address);
    if (!family || extra !== undefined || !/^\d+$/.test(prefix ?? "")
      || Number(prefix) > (family === 4 ? 32 : 128)) {
      throw new Error(`Некорректная подсеть в ${name}`);
    }
    addresses.addSubnet(address, Number(prefix), family === 4 ? "ipv4" : "ipv6");
  }
  return { networks, addresses };
}

export function createNetworkAccess(env: NodeJS.ProcessEnv) {
  const allowed = parseNetworks(env.INTERNAL_ACCESS_CIDRS ?? defaultNetworks, "INTERNAL_ACCESS_CIDRS");
  const trusted = parseNetworks(env.TRUSTED_PROXY_CIDRS ?? "", "TRUSTED_PROXY_CIDRS");
  const hasInternalAccess = (req: Request): boolean => {
    const ip = req.ip;
    const family = ip ? isIP(ip) : 0;
    if (!ip || !family) return false;
    return allowed.addresses.check(ip, family === 4 ? "ipv4" : "ipv6");
  };
  const requireInternalAccess: RequestHandler = (req, _res, next) => {
    next(hasInternalAccess(req) ? undefined : new Forbidden(internalAccessMessage));
  };
  const capabilities: RequestHandler = (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({ internalAccess: hasInternalAccess(req) });
  };
  return { trustedProxies: trusted.networks, requireInternalAccess, capabilities };
}

export const networkAccess = createNetworkAccess(process.env);
