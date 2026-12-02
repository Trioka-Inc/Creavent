import { BlockList, isIP } from 'node:net';

// Our own proxies: the Next.js server and Render's private network.
export const TRUSTED_PROXIES = ['127.0.0.0/8', '::1/128', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7'];

const trusted = new BlockList();
for (const range of TRUSTED_PROXIES) {
  const [network, prefix] = range.split('/') as [string, string];
  trusted.addSubnet(network, Number(prefix), network.includes(':') ? 'ipv6' : 'ipv4');
}

function isTrusted(ip: string) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1];
  const address = mapped ?? ip;
  const family = isIP(address);
  return family !== 0 && trusted.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

// The client's address: the right-most X-Forwarded-For entry our own proxies did not add, as Better Auth reads
// it for sign-ins (auth.ts). Entries to its left are the client's own and are ignored, so it can't pick its address.
export function clientIp(forwardedFor: string | string[] | undefined, socketIp: string) {
  const entries = [forwardedFor ?? []].flat().join(',').split(',').map((e) => e.trim()).filter(Boolean);
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if (!isTrusted(entries[i]!)) return entries[i]!;
  }
  return socketIp;
}
