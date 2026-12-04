import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

type Headers = Record<string, string | string[] | undefined>;

const SECRET_HEADER = 'x-creavent-proxy-secret';
const CLIENT_IP_HEADER = 'x-creavent-client-ip';

function digest(value: string) {
  return createHash('sha256').update(value).digest();
}

// The web app can run outside Render's private network (on Vercel), so its requests reach the API from a
// public address that clientIp would take for the visitor. The web app's proxy (apps/web/src/proxy.ts)
// sends the visitor's address with PROXY_SECRET. When the secret matches, that address replaces
// X-Forwarded-For, so sign-in limits and view counts (clientIp, Better Auth) see the visitor. Without it,
// nothing changes. The two headers are always removed.
export function trustWebProxy(headers: Headers, secret: string | undefined) {
  const sent = headers[SECRET_HEADER];
  const ip = headers[CLIENT_IP_HEADER];
  delete headers[SECRET_HEADER];
  delete headers[CLIENT_IP_HEADER];
  if (!secret || typeof sent !== 'string' || typeof ip !== 'string') return;
  if (!timingSafeEqual(digest(sent), digest(secret))) return;
  if (isIP(ip.trim()) === 0) return;
  headers['x-forwarded-for'] = ip.trim();
}
