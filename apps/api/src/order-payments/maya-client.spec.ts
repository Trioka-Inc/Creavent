import { appConfig } from '../config.js';
import { mayaClient, MayaError, mayaOutcome } from './maya-client.js';

// Shaped like Maya's published shared sandbox keys (https://developers.maya.ph/reference/sandbox-credentials-and-cards),
// but made up: a fixture, never a real key.
const config = { ...appConfig(), mayaPublicKey: 'pk-FixturePublic1', mayaSecretKey: 'sk-FixtureSecret1', mayaApiBase: 'https://pg-sandbox.paymaya.com' };
const basic = (key: string) => `Basic ${Buffer.from(`${key}:`).toString('base64')}`;

const input = {
  requestReferenceNumber: '3f2b9a64-4c1e-4f3a-9d7e-2a6b8c0d1e2f',
  totalAmount: '1315.00',
  items: [
    { name: 'Denim jacket', quantity: 1, amount: '450.00', totalAmount: '450.00' },
    { name: 'Vintage tote', quantity: 2, amount: '400.00', totalAmount: '800.00' },
    { name: 'Delivery', quantity: 1, amount: '65.00', totalAmount: '65.00' },
  ],
  redirectUrl: {
    success: 'http://localhost:3100/orders/8b0a3c1e-2f4d-4a6b-9c8d-1e2f3a4b5c6d?payment=success',
    failure: 'http://localhost:3100/orders/8b0a3c1e-2f4d-4a6b-9c8d-1e2f3a4b5c6d?payment=failure',
    cancel: 'http://localhost:3100/orders/8b0a3c1e-2f4d-4a6b-9c8d-1e2f3a4b5c6d?payment=cancel',
  },
  metadata: { orderPaymentId: '0f1e2d3c-4b5a-4968-8776-655443322110' },
};

// As the sandbox answered on 2026-11-29 (research T-1, T-2).
const created = { checkoutId: 'c0ffee00-1111-4222-8333-444455556666', redirectUrl: 'https://payments-web-sandbox.maya.ph/v2/checkout?id=c0ffee00-1111-4222-8333-444455556666' };
const payment = {
  id: created.checkoutId,
  isPaid: false,
  status: 'PENDING_TOKEN',
  amount: '1315',
  currency: 'PHP',
  canVoid: false,
  canRefund: false,
  canCapture: false,
  createdAt: '2026-11-29T13:40:00.000Z',
  updatedAt: '2026-11-29T13:40:00.000Z',
  requestReferenceNumber: input.requestReferenceNumber,
  metadata: input.metadata,
};

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

describe('mayaClient (03-payments-and-delivery.md §2.2, §2.4.6, §2.5)', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('creates a checkout with the public key, amounts in pesos as 2-decimal strings, and no buyer', async () => {
    fetchMock.mockResolvedValue(json(created));

    expect(await mayaClient(config).createCheckout(input)).toEqual(created);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe('https://pg-sandbox.paymaya.com/checkout/v1/checkouts');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ authorization: basic('pk-FixturePublic1'), 'content-type': 'application/json' });
    expect(JSON.parse(init.body)).toEqual({
      totalAmount: { value: '1315.00', currency: 'PHP' },
      requestReferenceNumber: input.requestReferenceNumber,
      items: [
        { name: 'Denim jacket', quantity: '1', amount: { value: '450.00' }, totalAmount: { value: '450.00' } },
        { name: 'Vintage tote', quantity: '2', amount: { value: '400.00' }, totalAmount: { value: '800.00' } },
        { name: 'Delivery', quantity: '1', amount: { value: '65.00' }, totalAmount: { value: '65.00' } },
      ],
      redirectUrl: input.redirectUrl,
      metadata: input.metadata,
    });
    expect(JSON.parse(init.body)).not.toHaveProperty('buyer');
  });

  it.each([
    ['an item total that is not the price times the quantity', { items: [{ ...input.items[0], totalAmount: '451.00' }, input.items[1], input.items[2]] }],
    ['items that do not add up to the total', { totalAmount: '1316.00' }],
    ['an amount that is not 2 decimals', { totalAmount: '1315', items: input.items }],
    ['a zero total', { totalAmount: '0.00', items: [{ name: 'Free', quantity: 1, amount: '0.00', totalAmount: '0.00' }] }],
  ])('refuses %s, before any request', async (_, change) => {
    await expect(mayaClient(config).createCheckout({ ...input, ...change })).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['https://payments.maya.ph/v2/checkout?id=x', 'https://payments.paymaya.com/checkout?id=x', 'https://evil.example/v2/checkout?id=x', 'http://payments-web-sandbox.maya.ph/v2/checkout?id=x', 'not a url'])(
    'refuses a payment page outside the sandbox, %j',
    async (redirectUrl) => {
      fetchMock.mockResolvedValue(json({ ...created, redirectUrl }));

      await expect(mayaClient(config).createCheckout(input)).rejects.toThrow('sandbox');
    },
  );

  it('accepts both sandbox payment page hosts: the documented one and the one the sandbox answers with', async () => {
    fetchMock.mockResolvedValue(json({ ...created, redirectUrl: 'https://payments-web-sandbox.paymaya.com/v2/checkout?id=x' }));
    await expect(mayaClient(config).createCheckout(input)).resolves.toMatchObject({ checkoutId: created.checkoutId });
  });

  it('throws a MayaError with the status and body on a refusal, and on a 200 that is not a checkout', async () => {
    const refusal = { code: 'PY0015', message: 'System error' };
    fetchMock.mockResolvedValueOnce(json(refusal, 400));
    await expect(mayaClient(config).createCheckout(input)).rejects.toMatchObject({ status: 400, body: refusal });

    fetchMock.mockResolvedValueOnce(new Response('<html>proxy</html>', { status: 200 }));
    await expect(mayaClient(config).createCheckout(input)).rejects.toBeInstanceOf(MayaError);
  });

  it('refuses a payment answer without isPaid', async () => {
    const { isPaid: _, ...withoutIsPaid } = payment;
    fetchMock.mockResolvedValue(json(withoutIsPaid));
    await expect(mayaClient(config).getPayment(created.checkoutId)).rejects.toBeInstanceOf(MayaError);
  });

  it('reads a payment with the secret key, the amount as Maya sends it', async () => {
    fetchMock.mockResolvedValue(json(payment));

    const result = await mayaClient(config).getPayment(created.checkoutId);

    expect(String(fetchMock.mock.calls[0][0])).toBe(`https://pg-sandbox.paymaya.com/payments/v1/payments/${created.checkoutId}`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'GET', headers: { authorization: basic('sk-FixtureSecret1') } });
    expect(result).toMatchObject({ id: created.checkoutId, status: 'PENDING_TOKEN', amount: '1315', currency: 'PHP' });
  });

  it('finds the checkouts made with a reference (an array), and none on 404', async () => {
    fetchMock.mockResolvedValueOnce(json([payment]));
    expect(await mayaClient(config).findByReference(input.requestReferenceNumber)).toEqual([expect.objectContaining({ id: created.checkoutId })]);
    expect(String(fetchMock.mock.calls[0][0])).toBe(`https://pg-sandbox.paymaya.com/payments/v1/payment-rrns/${input.requestReferenceNumber}`);
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ authorization: basic('sk-FixtureSecret1') });

    fetchMock.mockResolvedValueOnce(json({ code: 'PY0009', message: 'Payment does not exist' }, 404));
    expect(await mayaClient(config).findByReference(input.requestReferenceNumber)).toEqual([]);
  });

  it('cancels with the secret key, and reports a refused cancel (400) so the caller reads the payment', async () => {
    fetchMock.mockResolvedValueOnce(json({ ...payment, status: 'PAYMENT_CANCELLED' }));
    expect(await mayaClient(config).cancelPayment(created.checkoutId)).toBe('cancelled');
    expect(String(fetchMock.mock.calls[0][0])).toBe(`https://pg-sandbox.paymaya.com/payments/v1/payments/${created.checkoutId}/cancel`);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: 'POST', headers: { authorization: basic('sk-FixtureSecret1') } });

    fetchMock.mockResolvedValueOnce(json({ code: 'PY0010', message: 'Failed to process payment.' }, 400));
    expect(await mayaClient(config).cancelPayment(created.checkoutId)).toBe('refused');

    fetchMock.mockResolvedValueOnce(json({ code: 'K003' }, 401));
    await expect(mayaClient(config).cancelPayment(created.checkoutId)).rejects.toMatchObject({ status: 401 });
  });

  it('lists webhooks (none on 404) and creates one, with the secret key', async () => {
    fetchMock.mockResolvedValueOnce(json({ code: 'PY0038', message: 'Webhook does not exist' }, 404));
    expect(await mayaClient(config).listWebhooks()).toEqual([]);

    const hook = { id: 'w1', name: 'PAYMENT_SUCCESS', callbackUrl: 'https://example.test/api/webhooks/maya' };
    fetchMock.mockResolvedValueOnce(json(hook));
    expect(await mayaClient(config).createWebhook('PAYMENT_SUCCESS', hook.callbackUrl)).toMatchObject(hook);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ name: 'PAYMENT_SUCCESS', callbackUrl: hook.callbackUrl });
    expect(fetchMock.mock.calls[1][1].headers).toMatchObject({ authorization: basic('sk-FixtureSecret1') });
  });

  it.each([
    ['without keys', { mayaPublicKey: '', mayaSecretKey: '' }, 'Set MAYA_PUBLIC_KEY and MAYA_SECRET_KEY'],
    ["with Maya's production API", { mayaApiBase: 'https://pg.maya.ph' }, "Maya's production API"],
    ['with any other API host', { mayaApiBase: 'https://evil.example' }, 'MAYA_API_BASE must be'],
    ['with live mode', { paymentsMode: 'live' }, 'PAYMENTS_MODE must be test'],
  ])('refuses to send %s, even when called directly', async (_, change, message) => {
    const client = mayaClient({ ...config, ...change });
    await expect(client.getPayment('x')).rejects.toThrow(message);
    await expect(client.createCheckout(input)).rejects.toThrow(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls the local fake on a loopback base (the end-to-end test)', async () => {
    fetchMock.mockResolvedValue(json(payment));
    await mayaClient({ ...config, mayaApiBase: 'http://127.0.0.1:4010' }).getPayment('x');
    expect(String(fetchMock.mock.calls[0][0])).toBe('http://127.0.0.1:4010/payments/v1/payments/x');
  });
});

// Maya's payment statuses (https://developers.maya.ph/reference/understanding-payment-statuses-in-maya-checkout),
// grouped the way 03 §2.4.6 handles them.
describe('mayaOutcome', () => {
  it.each([
    ['PAYMENT_SUCCESS', 'paid'],
    ['PENDING_TOKEN', 'open'],
    ['PENDING_PAYMENT', 'open'],
    ['FOR_AUTHENTICATION', 'in_progress'],
    ['AUTHENTICATING', 'in_progress'],
    ['AUTH_SUCCESS', 'in_progress'],
    ['AUTH_NOT_ENROLLED', 'in_progress'],
    ['PAYMENT_PROCESSING', 'in_progress'],
    ['PAYMENT_FAILED', 'over'],
    ['AUTH_FAILED', 'over'],
    ['PAYMENT_CANCELLED', 'over'],
    ['PAYMENT_EXPIRED', 'over'],
    ['PAYMENT_INVALID', 'over'],
    ['ACCOUNT_ABUSE', 'over'],
    // Unknown, or hold and capture (not used): never release the items on a status we don't know.
    ['AUTHORIZED', 'in_progress'],
    ['SOMETHING_NEW', 'in_progress'],
  ])('%s is %s', (status, outcome) => {
    expect(mayaOutcome(status)).toBe(outcome);
  });
});
