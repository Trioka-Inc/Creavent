import { createSign, generateKeyPairSync } from 'node:crypto';
import { applyOnce, flattenForSignature, MAYA_SANDBOX_WEBHOOK_KEYS, verifyMayaWebhook, type WebhookEventLog } from './maya-webhook.js';

// Maya's "Webhook Security" example payload and its step 8 string
// (https://developers.maya.ph/reference/webhook-security).
const example = {
  id: 'e732f996-cb87-4120-b712-166d8183c01d',
  isPaid: true,
  status: 'PAYMENT_SUCCESS',
  amount: 10,
  currency: 'PHP',
  canVoid: true,
  canRefund: true,
  canCapture: false,
  createdAt: '2021-07-01T08:26:13.000Z',
  updatedAt: '2021-07-01T08:26:16.000Z',
  fundSource: { type: 'paymaya', description: 'PayMaya Account', details: { scheme: 'master-card', last4: '4154', first6: '545301', masked: '545301******4154', issuer: 'Others' } },
};
const step8 =
  'amount=10&canCapture=false&canRefund=true&canVoid=true&createdAt=2021-07-01T08:26:13.000Z&currency=PHP&fundSource.description=PayMaya Account&fundSource.details.first6=545301&fundSource.details.issuer=Others&fundSource.details.last4=4154&fundSource.details.masked=545301******4154&fundSource.details.scheme=master-card&fundSource.type=paymaya&id=e732f996-cb87-4120-b712-166d8183c01d&isPaid=true&status=PAYMENT_SUCCESS&updatedAt=2021-07-01T08:26:16.000Z';

// Maya's own example signature doesn't verify against its published keys (03 §2.4.2), so the tests sign
// with key pairs of their own and pass the public keys in.
const ours = generateKeyPairSync('rsa', { modulusLength: 2048 });
const second = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k: typeof ours) => k.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const keys = [pem(ours), pem(second)];

function sign(payload: Record<string, unknown>, key = ours, nonce = '4f6e517387d0a3fcb36ec0a15b04c654') {
  const v1 = createSign('RSA-SHA256').update(`${flattenForSignature(payload).sort().join('&')}&nonce=${nonce}`).sign(key.privateKey, 'hex');
  return `nonce=${nonce},v1=${v1}`;
}

const now = 1_764_400_000_000;

describe('flattenForSignature (Maya webhook signature v1)', () => {
  it("gives exactly Maya's documented string for its example payload", () => {
    expect(flattenForSignature(example).sort().join('&')).toBe(step8);
  });

  it('skips null, undefined, empty strings, empty arrays and empty objects, and indexes arrays', () => {
    expect(flattenForSignature({ a: null, b: undefined, c: '', d: [], e: {}, f: { g: {} }, h: [{ i: 1 }, 'x'], j: false, k: 0 }).sort()).toEqual(['h.0.i=1', 'h.1=x', 'j=false', 'k=0']);
  });
});

describe('verifyMayaWebhook (03-payments-and-delivery.md §2.4.2)', () => {
  const headers = (payload: Record<string, unknown>, at = now, key = ours) => ({ signature: sign(payload, key), timestamp: String(at) });

  it('accepts a payload signed with either key, within 5 minutes either way', () => {
    expect(verifyMayaWebhook(headers(example), example, keys, now)).toEqual({ ok: true });
    expect(verifyMayaWebhook(headers(example, now - 4 * 60_000, second), example, keys, now)).toEqual({ ok: true });
    expect(verifyMayaWebhook(headers(example, now + 4 * 60_000), example, keys, now)).toEqual({ ok: true });
  });

  it('refuses a key it was not given, as a production-signed webhook would be', () => {
    expect(verifyMayaWebhook(headers(example, now, stranger), example, keys, now)).toMatchObject({ ok: false });
  });

  it('refuses a changed payload', () => {
    const signed = headers(example);
    expect(verifyMayaWebhook(signed, { ...example, amount: 1 }, keys, now)).toMatchObject({ ok: false, reason: 'Signature mismatch' });
    expect(verifyMayaWebhook(signed, { ...example, extra: 'x' }, keys, now)).toMatchObject({ ok: false });
  });

  it('refuses a timestamp outside 5 minutes, in milliseconds', () => {
    expect(verifyMayaWebhook(headers(example, now - 5 * 60_000 - 1), example, keys, now)).toMatchObject({ ok: false, reason: 'Timestamp outside 5 minutes' });
    expect(verifyMayaWebhook(headers(example, now + 6 * 60_000), example, keys, now)).toMatchObject({ ok: false });
    // In seconds by mistake, it is decades off.
    expect(verifyMayaWebhook(headers(example, Math.floor(now / 1000)), example, keys, now)).toMatchObject({ ok: false });
  });

  it.each([
    ['no signature', { timestamp: String(now) }],
    ['no timestamp', { signature: 'nonce=a,v1=b' }],
    ['no nonce', { signature: 'v1=abcd', timestamp: String(now) }],
    ['no v1', { signature: 'nonce=abcd', timestamp: String(now) }],
    ['a timestamp that is not a number', { signature: 'nonce=a,v1=b', timestamp: 'soon' }],
    ['a signature that is not hex', { signature: 'nonce=a,v1=zz', timestamp: String(now) }],
  ])('refuses %s', (_, h) => {
    expect(verifyMayaWebhook(h, example, keys, now)).toMatchObject({ ok: false });
  });

  it("checks against Maya's two published sandbox keys by default, never the production ones", () => {
    expect(MAYA_SANDBOX_WEBHOOK_KEYS).toHaveLength(2);
    expect(MAYA_SANDBOX_WEBHOOK_KEYS.join('')).not.toContain('MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjCGhkjg1PQe0WVHCYdTT');
    expect(verifyMayaWebhook(headers(example), example, undefined, now)).toMatchObject({ ok: false });
  });
});

describe('applyOnce', () => {
  const log = (): WebhookEventLog & { ids: Set<string> } => {
    const ids = new Set<string>();
    return { ids, record: async (id) => (ids.has(id) ? false : (ids.add(id), true)) };
  };

  it('applies an event once per id', async () => {
    const events = log();
    const apply = vi.fn().mockResolvedValue(undefined);

    expect(await applyOnce(events, 'pay-1:PAYMENT_SUCCESS', apply)).toBe('applied');
    expect(await applyOnce(events, 'pay-1:PAYMENT_SUCCESS', apply)).toBe('duplicate');
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
