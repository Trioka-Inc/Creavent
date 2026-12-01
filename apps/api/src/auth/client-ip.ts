import { BlockList, isIP } from 'node:net';

// Our own proxies' private addresses (the Next.js server locally, Render's
// private network). Better Auth skips them too (auth.ts).
export const TRUSTED_PROXY_RANGES = ['127.0.0.0/8', '::1/128', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7'];

const trusted = new BlockList();
for (const range of TRUSTED_PROXY_RANGES) {
  const [address, bits] = range.split('/');
  trusted.addSubnet(address!, Number(bits), isIP(address!) === 6 ? 'ipv6' : 'ipv4');
}
const isPublic = (ip: string) => !trusted.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4');
const entries = (header: string) =>
  header
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

// From the right: skip our private hops, then `hops` public proxies (2 behind
// Vercel and Render's edge, docs/deploy-free.md); the next entry is the client.
// Entries further left are never read, so a client can't pick its address by
// prepending one. Null when the chain is too short or not addresses.
export function clientIpFromForwardedFor(header: string, hops: number): string | null {
  let skip = hops;
  const list = entries(header);
  for (let i = list.length - 1; i >= 0; i--) {
    const ip = list[i]!;
    if (!isIP(ip)) return null;
    if (!isPublic(ip)) continue;
    if (skip-- > 0) continue;
    return ip;
  }
  return null;
}

// For LOG_FORWARDED_FOR: the chain's shape, never the addresses.
export function describeForwardedFor(header: string) {
  const list = entries(header);
  const publicAt = list.flatMap((ip, i) => (isIP(ip) && isPublic(ip) ? [i + 1] : []));
  return `X-Forwarded-For: ${list.length} ${list.length === 1 ? 'entry' : 'entries'}, public at ${publicAt.join(', ') || 'none'}`;
}
