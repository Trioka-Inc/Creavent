import { createVerify } from 'node:crypto';

// Maya's two sandbox webhook signing keys, as published on "Webhook Security"
// (https://developers.maya.ph/reference/webhook-security). Only the sandbox ones: a webhook signed for
// production fails the check, which is one more live-mode guard (03 §2.7).
// shortcut: in code, not config; move them to an environment variable if Maya starts rotating them.
export const MAYA_SANDBOX_WEBHOOK_KEYS = [
  `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjNkSX6p+goDPaPAYuTzT
zKTCBeLhh8FkPMbZxDKTUxF93dOwiC7jsdx7KyopupeLosiVlbs+gpAJ7XBQP/Ex
giyzXC9TljpyvkUQfyRPMAMKq+BzxdUliTl6hgrLBsH28CP5FuPHCsfxDXe7mDtv
9H4mP3SKO0HfkZ45tudxD9CWbwWKF0lU9LRbLlJ0y7KEaK7Rv9fI1Dp/KPT+9pls
tU+CPNKaxJjGRKGuxW2AOCabSD0cTZNXki+K51mNoma7Mj1HMhnsR68FGJvCqk1q
Wsr3q8+EUMVPBMX+5nKATfZYGvxg4ytzT8pnEVeWl6phYKviB9aVVwurh1gDJB4r
lQIDAQAB
-----END PUBLIC KEY-----`,
  `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAp14gezqq4dGWu7EZ7BHx
8wD3y1hqxwQR7UYPXtXJP+WngN4wqwatjsnQaRGnmdPRG8VEzUzw9PlR7t7P24uW
+J08xBrtTVouD2MKglcIcy13rt1XL79zr/LIAFMFI6f4O8/OQi1xsGsZ6xarD+wl
OQKG4W66I3yp2jNAbge25eSPuo0BNqPWvebMcIYJu4f3Fxu1eDgeM6zCEqLc6+jX
cNTP/zFHCvQaiIlLOqfgXDRPBcHPPZ2qcB99UVPAHXBKsKdtBB2w2qT2l99MlTAB
iRy+IKtVQcQyRP7T8blegO25x35G2CZ3VCKPkmUen3eXQ4+r5fVlzEIBSfNvBwT9
jQIDAQAB
-----END PUBLIC KEY-----`,
];

// Maya's suggested tolerance for X-Maya-Webhook-Timestamp, which is in milliseconds.
const TOLERANCE_MS = 5 * 60_000;

// Maya's flattening: dotted keys for objects and array indexes, skipping null, undefined, empty strings,
// empty arrays and empty objects. Values as String() gives them.
export function flattenForSignature(obj: Record<string, unknown>, prefix = '', out: string[] = []): string[] {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v === null || v === undefined || v === '' || (typeof v === 'object' && Object.keys(v).length === 0)) continue;
    if (typeof v === 'object') flattenForSignature(v as Record<string, unknown>, key, out);
    else out.push(`${key}=${String(v as string | number | boolean)}`);
  }
  return out;
}

// Webhook signature v1 (https://developers.maya.ph/reference/webhook-security): RSA-SHA256 over the
// sorted flattened parsed body plus `&nonce=<nonce>`, checked with either key, and a timestamp within
// 5 minutes. Unproven on a real webhook until one is captured (03 §2.4.2, §12).
export function verifyMayaWebhook(
  headers: { signature?: string; timestamp?: string },
  payload: Record<string, unknown>,
  publicKeys: string[] = MAYA_SANDBOX_WEBHOOK_KEYS,
  now = Date.now(),
): { ok: true } | { ok: false; reason: string } {
  const at = Number(headers.timestamp);
  if (!headers.signature || !headers.timestamp || !Number.isFinite(at)) return { ok: false, reason: 'Missing X-Maya-Webhook-Signature or X-Maya-Webhook-Timestamp' };
  if (Math.abs(now - at) > TOLERANCE_MS) return { ok: false, reason: 'Timestamp outside 5 minutes' };
  const parts = new Map(headers.signature.split(',').map((p) => [p.slice(0, p.indexOf('=')).trim(), p.slice(p.indexOf('=') + 1).trim()]));
  const nonce = parts.get('nonce');
  const v1 = parts.get('v1');
  if (!nonce || !v1 || !/^[0-9a-f]+$/i.test(v1)) return { ok: false, reason: 'Malformed X-Maya-Webhook-Signature' };
  const signed = `${flattenForSignature(payload).sort().join('&')}&nonce=${nonce}`;
  const valid = publicKeys.some((key) => {
    try {
      return createVerify('RSA-SHA256').update(signed).verify(key, v1, 'hex');
    } catch {
      return false;
    }
  });
  return valid ? { ok: true } : { ok: false, reason: 'Signature mismatch' };
}

// Every webhook is applied once per provider event id (00-overview.md §4). Maya sends no event id, so the
// id is `${payment id}:${status}` (03 §2.4.4). Implemented on payment_webhook_events with a skip on
// conflict, recorded and applied in one transaction, so a failed apply leaves no record and Maya's
// retry applies it.
export interface WebhookEventLog {
  // Records the id. False when it was recorded before.
  record(providerEventId: string): Promise<boolean>;
}

export async function applyOnce(log: WebhookEventLog, providerEventId: string, apply: () => Promise<void>) {
  if (!(await log.record(providerEventId))) return 'duplicate' as const;
  await apply();
  return 'applied' as const;
}
