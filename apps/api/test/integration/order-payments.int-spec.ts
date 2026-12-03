import type { INestApplication } from '@nestjs/common';
import { createSign, generateKeyPairSync } from 'node:crypto';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { OutboxService } from '../../src/notifications/outbox.service.js';
import { cancelOpenOrders } from '../../src/orders/order-status.js';
import { PAY_GRACE_MS, runPaymentJobs } from '../../src/order-payments/checkout.js';
import { flattenForSignature } from '../../src/order-payments/maya-webhook.js';
import { PublicRefreshService } from '../../src/public/public-refresh.service.js';
import { agent, createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createUser } from './factories.js';
import { FakeMaya } from './fake-maya.js';
import { createConsumer, createLiveMarket, createOrder, type LiveMarket } from './orders.js';

// Paying for an accepted order with Maya Checkout, faked (docs/event-shop/01-data-and-api.md §3.2, §3.3, §5.4,
// §5.6, §6; 03-payments-and-delivery.md §2, §10.2, §10.3; 02 P7 and F10).
describe('order payments', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let maya: FakeMaya;
  let market: LiveMarket;
  let consumer: Awaited<ReturnType<typeof createConsumer>>;
  const cutoff = process.env.ORDER_CUTOFF_MINUTES;
  // The test's own signing keys: Maya's example signature doesn't verify against its published keys (03 §2.4.2).
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });

  beforeAll(() => {
    prisma = createTestPrisma();
    process.env.ORDER_CUTOFF_MINUTES = '0';
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    maya = new FakeMaya();
    app = await createTestApp(undefined, { maya, webhookKeys: [keys.publicKey.export({ type: 'spki', format: 'pem' }).toString()] });
    vi.spyOn(app.get(PublicRefreshService), 'refresh').mockResolvedValue();
    market = await createLiveMarket(prisma);
    consumer = await createConsumer(prisma);
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    process.env.ORDER_CUTOFF_MINUTES = cutoff;
    await prisma.$disconnect();
  });

  const shopper = () => signInAs(app, consumer.user.email);
  const emails = (type: string) => prisma.emailNotification.findMany({ where: { type: type as never }, orderBy: { toEmail: 'asc' } });
  // A booth order's payment and pay_by are its market order's (05 §4.1).
  const shared = (order: { marketOrderId: string }) => prisma.marketOrder.findUniqueOrThrow({ where: { id: order.marketOrderId } });
  const payment = (orderId: string) => prisma.orderPayment.findFirstOrThrow({ where: { marketOrder: { orders: { some: { id: orderId } } } } });
  const jobs = (now = new Date()) => runPaymentJobs({ prisma, outbox: app.get(OutboxService), maya }, now);
  const accepted = (overrides: Parameters<typeof createOrder>[3] = {}) => createOrder(prisma, market, consumer.user.id, { status: 'accepted', ...overrides });

  // Pays through the API: the consumer's Pay, then Maya's answer for the checkout it made.
  async function pay(orderId: string, browser?: Awaited<ReturnType<typeof shopper>>) {
    const res = await (browser ?? (await shopper())).post(`/api/orders/${orderId}/pay`);
    expect(res.status).toBe(200);
    return res.body.checkoutUrl as string;
  }

  // A webhook as Maya signs it, over `body`; `sent` is what reaches us (a tampered body when it differs).
  function signed(body: Record<string, unknown>, at = Date.now(), sent = body) {
    const nonce = 'a1b2c3d4';
    const v1 = createSign('RSA-SHA256').update(`${flattenForSignature(body).sort().join('&')}&nonce=${nonce}`).sign(keys.privateKey, 'hex');
    return agent(app).post('/api/webhooks/maya').set('X-Maya-Webhook-Signature', `nonce=${nonce},v1=${v1}`).set('X-Maya-Webhook-Timestamp', String(at)).send(sent);
  }

  describe('accept', () => {
    it('sets pay_by to the acceptance plus ORDER_PAY_MINUTES, starts a pending payment for the total, and emails the time', async () => {
      const order = await createOrder(prisma, market, consumer.user.id);
      const res = await (await signInAs(app, market.vendor.user.email)).post(`/api/vendor/orders/${order.id}/accept`);

      expect(res.status).toBe(200);
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { marketOrder: { include: { payment: true } } } });
      const shared = row.marketOrder;
      // The only booth answered, so payment opens with its accept (05 §5.1).
      expect(shared.paymentOpenedAt!.getTime()).toBe(row.acceptedAt!.getTime());
      expect(shared.payBy!.getTime() - row.acceptedAt!.getTime()).toBe(10 * 60_000);
      expect(res.body.payBy).toBe(shared.payBy!.toISOString());
      expect(shared.payment).toMatchObject({ status: 'pending', currency: 'PHP', providerCheckoutId: null });
      expect(shared.payment!.amount.toFixed(2)).toBe('1315.00');
      const [email] = await emails('market_order_payable');
      expect(email!.payload).toMatchObject({ total: '₱1,315', payBy: expect.stringMatching(/^\d{1,2}(:\d{2})? [AP]M$/) });
    });

    it('lists the payment window in the vendor inbox: payBy on the order, and payMinutes for the confirmation', async () => {
      await accepted();
      const res = await (await signInAs(app, market.vendor.user.email)).get('/api/vendor/orders');

      expect(res.body).toMatchObject({ payMinutes: 10, orders: [{ status: 'accepted', payBy: expect.any(String), payExtendedAt: null }] });
    });
  });

  describe('Pay', () => {
    it("creates one Maya checkout for the order's total, in pesos, with no buyer data, and sends the consumer to it", async () => {
      const order = await accepted();
      const url = await pay(order.id);

      const checkout = maya.last();
      expect(url).toBe(`https://payments-web-sandbox.maya.ph/v2/checkout?id=${checkout.id}`);
      expect(checkout.input).toEqual({
        requestReferenceNumber: expect.stringMatching(/^[0-9a-f-]{36}$/),
        totalAmount: '1315.00',
        items: [
          { name: 'Denim jacket', quantity: 1, amount: '450.00', totalAmount: '450.00' },
          { name: 'Vintage tote', quantity: 1, amount: '800.00', totalAmount: '800.00' },
          { name: 'Delivery', quantity: 1, amount: '65.00', totalAmount: '65.00' },
        ],
        redirectUrl: {
          success: `http://localhost:3100/orders/${order.marketOrderId}?payment=success`,
          failure: `http://localhost:3100/orders/${order.marketOrderId}?payment=failure`,
          cancel: `http://localhost:3100/orders/${order.marketOrderId}?payment=cancel`,
        },
        metadata: { orderPaymentId: (await payment(order.id)).id },
      });
      expect(await payment(order.id)).toMatchObject({ status: 'pending', providerCheckoutId: checkout.id, checkoutUrl: url, providerReference: checkout.input.requestReferenceNumber, providerStatus: 'PENDING_TOKEN' });
    });

    it('sends the consumer back to the same checkout while Maya still takes payment on it', async () => {
      const order = await accepted();
      const browser = await shopper();
      const first = await pay(order.id, browser);

      expect(await pay(order.id, browser)).toBe(first);
      expect(maya.count('create')).toBe(1);
    });

    it('answers a second tap while the first is still making the checkout, and makes one checkout (verifier P4)', async () => {
      const order = await accepted();
      const browser = await shopper();
      const create = maya.createCheckout.bind(maya);
      maya.createCheckout = async (input) => {
        await new Promise((resolve) => setTimeout(resolve, 800));
        return create(input);
      };

      const first = browser.post(`/api/orders/${order.id}/pay`).then((res) => res);
      await new Promise((resolve) => setTimeout(resolve, 300));
      const second = await browser.post(`/api/orders/${order.id}/pay`);

      expect(second).toMatchObject({ status: 409, body: { message: 'Your payment is already being prepared. Try again in a moment.' } });
      expect((await first).body.checkoutUrl).toContain(maya.last().id);
      expect(maya.count('create')).toBe(1);
      expect(maya.count('cancel')).toBe(0);
    });

    it("is refused after pay_by, for an order that isn't accepted, and for another consumer's order", async () => {
      const browser = await shopper();
      const late = await accepted({ payBy: new Date(Date.now() - 1000) });
      expect(await browser.post(`/api/orders/${late.id}/pay`)).toMatchObject({ status: 409, body: { message: 'Time to pay for this order has ended' } });
      const placed = await createOrder(prisma, market, consumer.user.id);
      expect((await browser.post(`/api/orders/${placed.id}/pay`)).status).toBe(409);
      const other = await createOrder(prisma, market, (await createConsumer(prisma)).user.id, { status: 'accepted' });
      expect((await browser.post(`/api/orders/${other.id}/pay`)).status).toBe(404);
      expect(maya.count('create')).toBe(0);
    });

    it('answers 503 without Maya keys and stores nothing, so the order still ends at pay_by', async () => {
      maya.configured = false;
      const order = await accepted({ payBy: new Date(Date.now() + 60_000) });

      expect((await (await shopper()).post(`/api/orders/${order.id}/pay`)).status).toBe(503);
      expect(await payment(order.id)).toMatchObject({ providerReference: null, providerCheckoutId: null });
      expect(await jobs(new Date(Date.now() + 60_000 + PAY_GRACE_MS + 1000))).toMatchObject({ expired: 1 });
      expect(maya.calls).toEqual([]);
    });

    it("answers 503 when Maya refuses, and after a create that timed out, cancels whatever that create made before starting again", async () => {
      const order = await accepted();
      const browser = await shopper();
      // Taps more than 15 seconds apart: a closer one is answered "already being prepared" (P4 below).
      const later = () => prisma.orderPayment.update({ where: { marketOrderId: order.marketOrderId }, data: { updatedAt: new Date(Date.now() - 60_000) } });
      maya.nextCreate = 'error';
      expect(await browser.post(`/api/orders/${order.id}/pay`)).toMatchObject({ status: 503, body: { message: expect.stringContaining("couldn't reach Maya") } });

      await later();
      maya.nextCreate = 'timeout';
      expect((await browser.post(`/api/orders/${order.id}/pay`)).status).toBe(503);
      const stray = maya.last();
      expect(stray.status).toBe('PENDING_TOKEN');
      await later();

      const url = await pay(order.id, browser);
      expect(stray.status).toBe('PAYMENT_CANCELLED');
      expect(url).toContain(maya.last().id);
      expect(maya.last().input.requestReferenceNumber).not.toBe(stray.input.requestReferenceNumber);
    });
  });

  describe('learning the result', () => {
    it('marks the order paid when Maya says so: the payment with its method, both emails, and the commission as placed (F10)', async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      maya.pay(maya.last().id, 'card');

      const res = await browser.post(`/api/orders/${order.id}/payment/check`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'paid', canPay: false, canCancel: false, paidAt: expect.any(String), payment: { status: 'paid', method: 'card', amount: 1315, inProgress: false } });
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(row.paidAt).not.toBeNull();
      expect(await payment(order.id)).toMatchObject({ status: 'paid', method: 'card', providerStatus: 'PAYMENT_SUCCESS' });
      expect([row.commissionRate.toFixed(4), row.commissionAmount.toFixed(2)]).toEqual(['0.1000', '125.00']);
      const sent = await emails('order_paid');
      expect(sent).toHaveLength(2);
      expect(sent).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ toEmail: consumer.user.email, payload: expect.objectContaining({ audience: 'consumer', method: 'Card' }) }),
          expect.objectContaining({ toEmail: market.vendor.user.email, payload: expect.objectContaining({ audience: 'vendor', vendorAmount: '₱1,125' }) }),
        ]),
      );
      const vendor = await (await signInAs(app, market.vendor.user.email)).get(`/api/vendor/orders/${order.id}`);
      expect(vendor.body).toMatchObject({ status: 'paid', commissionAmount: 125, vendorAmount: 1125, history: expect.arrayContaining([{ status: 'paid', at: expect.any(String) }]) });
    });

    it("doesn't mark paid a PAYMENT_SUCCESS without isPaid: true (verifier P2)", async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      maya.pay(maya.last().id);
      const answer = maya.payment.bind(maya);
      maya.payment = (c) => ({ ...answer(c), isPaid: undefined as unknown as boolean });

      await browser.post(`/api/orders/${order.id}/payment/check`);

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('accepted');
      expect((await payment(order.id)).status).toBe('pending');
    });

    it('checks at most once every 5 seconds per order', async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      await prisma.orderPayment.update({ where: { marketOrderId: order.marketOrderId }, data: { checkedAt: null } });

      expect((await browser.post(`/api/orders/${order.id}/payment/check`)).status).toBe(200);
      expect((await browser.post(`/api/orders/${order.id}/payment/check`)).status).toBe(429);
    });

    it('ends a failed attempt, and Try again makes a new checkout once Maya says the old one is final', async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      const first = maya.last();
      maya.set(first.id, 'PAYMENT_FAILED');

      const res = await browser.post(`/api/orders/${order.id}/payment/check`);
      expect(res.body).toMatchObject({ status: 'awaiting_payment', canPay: true, payment: { status: 'failed' } });

      const url = await pay(order.id, browser);
      const second = maya.last();
      expect(second.id).not.toBe(first.id);
      expect(url).toContain(second.id);
      expect(second.input.requestReferenceNumber).not.toBe(first.input.requestReferenceNumber);
      expect(await payment(order.id)).toMatchObject({ status: 'pending', providerCheckoutId: second.id, failedAt: null });

      // A word about the old attempt changes nothing; the new one is what pays.
      expect((await signed({ id: first.id, isPaid: false, status: 'PAYMENT_FAILED', amount: '1315', currency: 'PHP' })).status).toBe(200);
      expect((await payment(order.id)).status).toBe('pending');
      maya.pay(second.id);
      await prisma.orderPayment.update({ where: { marketOrderId: order.marketOrderId }, data: { checkedAt: null } });
      await browser.post(`/api/orders/${order.id}/payment/check`);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
    });

    it('reads a checkout held as failed before Try again replaces it, so a payment that went through after all is kept', async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      const id = maya.last().id;
      maya.set(id, 'AUTH_FAILED');
      await browser.post(`/api/orders/${order.id}/payment/check`);
      expect((await payment(order.id)).status).toBe('failed');
      maya.pay(id);

      expect(await browser.post(`/api/orders/${order.id}/pay`)).toMatchObject({ status: 409, body: { message: 'Your payment went through. Refresh to see it.' } });

      expect(maya.count('create')).toBe(1);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
      expect(await payment(order.id)).toMatchObject({ status: 'paid', providerCheckoutId: id });
    });

    it('starts a new checkout when the consumer left the old one with Back to Merchant', async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      const first = maya.last();
      maya.set(first.id, 'PAYMENT_CANCELLED');

      await pay(order.id, browser);

      expect(maya.count('create')).toBe(2);
      expect(maya.last().id).not.toBe(first.id);
    });

    it('keeps the items held while Maya authenticates the payment: no Pay, no new checkout', async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      maya.set(maya.last().id, 'FOR_AUTHENTICATION');

      expect(await browser.post(`/api/orders/${order.id}/pay`)).toMatchObject({ status: 409, body: { message: expect.stringContaining('being confirmed') } });
      const res = await browser.get(`/api/orders/${order.id}`);
      expect(res.body).toMatchObject({ status: 'awaiting_payment', canPay: false, payment: { status: 'pending', inProgress: true } });
      expect(maya.count('create')).toBe(1);
    });

    it("doesn't mark paid an amount or currency that doesn't match, and alerts staff once", async () => {
      await createUser(prisma, { isAdmin: true });
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      maya.set(maya.last().id, 'PAYMENT_SUCCESS', { amount: '1.00' });

      await browser.post(`/api/orders/${order.id}/payment/check`);
      await prisma.orderPayment.update({ where: { marketOrderId: order.marketOrderId }, data: { checkedAt: null } });
      await browser.post(`/api/orders/${order.id}/payment/check`);

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('accepted');
      expect((await payment(order.id)).status).toBe('pending');
      expect(await emails('staff_alert')).toMatchObject([{ payload: { reason: 'payment_problem' } }]);
      // Staff settle it: the consumer waits on "Confirming payment", with no Pay that would only be refused.
      expect((await browser.get(`/api/orders/${order.id}`)).body).toMatchObject({ canPay: false, payment: { inProgress: true } });
    });

    it('asks Maya about open checkouts nobody checked for a minute (the consumer never came back)', async () => {
      const order = await accepted();
      await pay(order.id);
      expect(await jobs()).toMatchObject({ paid: 0 });
      maya.pay(maya.last().id);

      // Checked a moment ago: not again within the minute.
      expect(await jobs()).toMatchObject({ paid: 0 });
      expect(await jobs(new Date(Date.now() + 61_000))).toMatchObject({ paid: 1 });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
    });
  });

  describe('the webhook (POST /api/webhooks/maya)', () => {
    const body = (id: string, status = 'PAYMENT_SUCCESS', amount: string | number = '1315') => ({
      id,
      isPaid: status === 'PAYMENT_SUCCESS',
      status,
      amount,
      currency: 'PHP',
      canVoid: true,
      canRefund: true,
      canCapture: false,
      createdAt: '2026-11-29T13:40:00.000Z',
      updatedAt: '2026-11-29T13:41:00.000Z',
      fundSource: { type: 'paymaya', id: null, description: 'PayMaya Account', details: {} },
      requestReferenceNumber: 'x',
    });

    it("never marks paid from the webhook's own body: it reads the payment from Maya (verifier P1, P3)", async () => {
      const order = await accepted();
      await pay(order.id);
      const gets = maya.count('get');

      // Signed, but Maya still says PENDING_TOKEN (a replay, or a body that isn't Maya's view now).
      expect(await signed(body(maya.last().id, 'PAYMENT_SUCCESS'))).toMatchObject({ status: 200, body: { received: true } });

      expect(maya.count('get')).toBe(gets + 1);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('accepted');
      expect((await payment(order.id)).status).toBe('pending');
    });

    it('applies a signed PAYMENT_SUCCESS once Maya confirms it, once even when Maya sends it again', async () => {
      const order = await accepted();
      await pay(order.id);
      maya.pay(maya.last().id);
      const event = body(maya.last().id, 'PAYMENT_SUCCESS', 1315);

      expect(await signed(event)).toMatchObject({ status: 200, body: { received: true } });
      expect(await signed(event)).toMatchObject({ status: 200, body: { received: true } });

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
      expect(await emails('order_paid')).toHaveLength(2);
      // And one delivery (03 §10.3).
      expect(await prisma.delivery.count({ where: { marketOrderId: order.marketOrderId } })).toBe(1);
      expect(await prisma.paymentWebhookEvent.findMany()).toMatchObject([{ providerEventId: `${event.id}:PAYMENT_SUCCESS`, type: 'PAYMENT_SUCCESS', processedAt: expect.any(Date) }]);
    });

    it('ends the attempt on PAYMENT_FAILED', async () => {
      const order = await accepted();
      await pay(order.id);
      maya.set(maya.last().id, 'PAYMENT_FAILED');

      await signed(body(maya.last().id, 'PAYMENT_FAILED'));

      expect((await payment(order.id)).status).toBe('failed');
    });

    it('refuses a bad signature, another key, a changed body and a stale timestamp with 401, and changes nothing', async () => {
      const order = await accepted();
      await pay(order.id);
      const event = body(maya.last().id);
      const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
      const v1 = createSign('RSA-SHA256').update(`${flattenForSignature(event).sort().join('&')}&nonce=n`).sign(stranger.privateKey, 'hex');

      expect((await agent(app).post('/api/webhooks/maya').send(event)).status).toBe(401);
      expect((await agent(app).post('/api/webhooks/maya').set('X-Maya-Webhook-Signature', `nonce=n,v1=${v1}`).set('X-Maya-Webhook-Timestamp', String(Date.now())).send(event)).status).toBe(401);
      expect((await signed(event, Date.now() - 6 * 60_000)).status).toBe(401);
      expect((await signed(event, Date.now(), { ...event, amount: '1' })).status).toBe(401);

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('accepted');
      expect(await prisma.paymentWebhookEvent.count()).toBe(0);
    });

    it("answers 200 for another key holder's payment, reads nothing and stores nothing of it", async () => {
      expect((await signed(body('someone-elses-checkout'))).status).toBe(200);
      expect(await prisma.paymentWebhookEvent.count()).toBe(0);
      expect(maya.calls).toEqual([]);
    });
  });

  describe('time to pay (pay_by)', () => {
    const afterGrace = (order: { payBy: Date | null }) => new Date(order.payBy!.getTime() + PAY_GRACE_MS + 1000);

    it('waits the 2-minute grace, then cancels the checkout at Maya and ends the order and its payment, emailing both sides', async () => {
      const order = await accepted({ payBy: new Date(Date.now() - 1000) });
      await prisma.orderPayment.update({ where: { marketOrderId: order.marketOrderId }, data: { providerCheckoutId: 'c1', checkoutUrl: 'https://payments-web-sandbox.maya.ph/v2/checkout?id=c1', providerReference: 'r1' } });
      maya.checkouts.set('c1', { id: 'c1', input: { requestReferenceNumber: 'r1' } as never, status: 'PENDING_TOKEN', amount: '1315', currency: 'PHP', method: null });

      expect(await jobs()).toMatchObject({ expired: 0 });
      expect(maya.count('cancel')).toBe(0);

      expect(await jobs(afterGrace(await shared(order)))).toMatchObject({ expired: 1 });
      expect(maya.checkouts.get('c1')!.status).toBe('PAYMENT_CANCELLED');
      expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ status: 'payment_expired', paymentExpiredAt: expect.any(Date) });
      expect(await prisma.marketOrder.findUniqueOrThrow({ where: { id: order.marketOrderId }, include: { payment: true } })).toMatchObject({ status: 'payment_expired', paymentExpiredAt: expect.any(Date), payment: { status: 'expired', expiredAt: expect.any(Date) } });
      expect(await emails('order_payment_expired')).toHaveLength(2);
      expect(await jobs(afterGrace(await shared(order)))).toMatchObject({ expired: 0 });
    });

    it('ends an order that never opened a checkout without calling Maya', async () => {
      const order = await accepted({ payBy: new Date(Date.now() - PAY_GRACE_MS - 1000) });

      expect(await jobs()).toMatchObject({ expired: 1 });
      expect(maya.calls).toEqual([]);
      expect((await payment(order.id)).status).toBe('expired');
    });

    it('marks the order paid when Maya refuses the cancel because it was paid', async () => {
      const order = await accepted();
      await pay(order.id);
      maya.pay(maya.last().id);

      await jobs(afterGrace(await shared(order)));

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
    });

    it('keeps the items held while a payment is still in progress, and ends the order once Maya says it failed', async () => {
      const order = await accepted();
      await pay(order.id);
      const id = maya.last().id;
      maya.set(id, 'AUTHENTICATING');
      const later = afterGrace(await shared(order));

      expect(await jobs(later)).toMatchObject({ expired: 0 });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('accepted');
      expect((await (await shopper()).get(`/api/orders/${order.id}`)).body).toMatchObject({ canPay: false, payment: { inProgress: true } });

      maya.set(id, 'AUTH_FAILED');
      expect(await jobs(new Date(later.getTime() + 61_000))).toMatchObject({ expired: 1 });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('payment_expired');
    });
  });

  describe('time to pay, the edge cases', () => {
    it('reads a checkout held as failed once more at pay_by, so a payment that went through after all is kept (verifier P5)', async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      const id = maya.last().id;
      maya.set(id, 'AUTH_FAILED');
      await browser.post(`/api/orders/${order.id}/payment/check`);
      expect((await payment(order.id)).status).toBe('failed');
      maya.pay(id);

      const row = await shared(order);
      await jobs(new Date(row.payBy!.getTime() + PAY_GRACE_MS + 1000));

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
      expect((await payment(order.id)).status).toBe('paid');
    });

    it('ends an order whose paid amount never matched once the grace has passed, after the one staff alert (verifier P6)', async () => {
      await createUser(prisma, { isAdmin: true });
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      maya.set(maya.last().id, 'PAYMENT_SUCCESS', { amount: '1314.99' });
      await browser.post(`/api/orders/${order.id}/payment/check`);

      const row = await shared(order);
      await jobs(new Date(row.payBy!.getTime() + PAY_GRACE_MS + 1000));
      await jobs(new Date(row.payBy!.getTime() + 3_600_000));

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('payment_expired');
      expect(await emails('staff_alert')).toMatchObject([{ payload: { reason: 'payment_problem' } }]);
    });
  });

  describe('the one extension', () => {
    it('adds ORDER_PAY_EXTENSION_MINUTES once, in the last minute only', async () => {
      const browser = await shopper();
      const early = await accepted({ payBy: new Date(Date.now() + 5 * 60_000) });
      expect(await browser.post(`/api/orders/${early.id}/extend-payment`)).toMatchObject({ status: 409, body: { message: 'You can add time in the last minute only' } });

      const payBy = new Date(Date.now() + 30_000);
      const order = await accepted({ payBy });
      const res = await browser.post(`/api/orders/${order.id}/extend-payment`);
      expect(res.status).toBe(200);
      expect(Date.parse(res.body.payBy) - payBy.getTime()).toBe(5 * 60_000);
      expect(res.body).toMatchObject({ payExtendedAt: expect.any(String), payExtensionMinutes: 5 });
      expect(await browser.post(`/api/orders/${order.id}/extend-payment`)).toMatchObject({ status: 409, body: { message: 'You already added time to this order' } });

      const late = await accepted({ payBy: new Date(Date.now() - 1000) });
      expect((await browser.post(`/api/orders/${late.id}/extend-payment`)).status).toBe(409);
    });
  });

  describe('cancel while paying', () => {
    it('cancels the open checkout at Maya first, so the canceled order cannot be paid', async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);

      expect((await browser.post(`/api/orders/${order.id}/cancel`)).body).toMatchObject({ status: 'canceled' });
      expect(maya.last().status).toBe('PAYMENT_CANCELLED');
      expect((await payment(order.id)).status).toBe('expired');
    });

    it('is refused while Maya confirms a payment, and once it went through (the order is then paid)', async () => {
      const order = await accepted();
      const browser = await shopper();
      await pay(order.id, browser);
      maya.set(maya.last().id, 'PAYMENT_PROCESSING');
      expect(await browser.post(`/api/orders/${order.id}/cancel`)).toMatchObject({ status: 409, body: { message: expect.stringContaining('being confirmed') } });

      maya.pay(maya.last().id);
      expect(await browser.post(`/api/orders/${order.id}/cancel`)).toMatchObject({ status: 409, body: { message: expect.stringContaining('Your payment went through') } });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('paid');
    });

    it("refuses the vendor's cancel once the customer paid", async () => {
      const order = await accepted();
      await pay(order.id);
      maya.pay(maya.last().id);

      const res = await (await signInAs(app, market.vendor.user.email)).post(`/api/vendor/orders/${order.id}/cancel`).send({ reason: 'Accepted by mistake' });

      expect(res).toMatchObject({ status: 409, body: { message: "The customer just paid, so this order can't be canceled" } });
    });

    it('cancels within a minute the open checkout of an order the system canceled (it calls no provider)', async () => {
      const order = await accepted();
      await pay(order.id);
      await prisma.$transaction((tx) => cancelOpenOrders(tx, app.get(OutboxService), { id: order.id }, 'The event was canceled', null));
      expect(maya.last().status).toBe('PENDING_TOKEN');

      await jobs();

      expect(maya.last().status).toBe('PAYMENT_CANCELLED');
      expect(await payment(order.id)).toMatchObject({ status: 'expired', providerStatus: 'PAYMENT_CANCELLED' });
      await jobs();
      expect(maya.count('cancel')).toBe(1);
    });

    it('records a payment made on such a checkout before the job ended it as a late payment, through the job', async () => {
      await createUser(prisma, { isAdmin: true });
      const order = await accepted();
      await pay(order.id);
      await prisma.$transaction((tx) => cancelOpenOrders(tx, app.get(OutboxService), { id: order.id }, 'The event was canceled', null));
      maya.pay(maya.last().id);

      await jobs();

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('canceled');
      expect((await payment(order.id)).status).toBe('paid');
      expect(await emails('staff_alert')).toMatchObject([{ payload: { reason: 'late_payment' } }]);
    });

    it("records a payment Maya confirms after a system cancel as paid, leaves the order canceled, and alerts staff (a late payment)", async () => {
      await createUser(prisma, { isAdmin: true });
      const order = await accepted();
      await pay(order.id);
      // A system cancel (event hidden) doesn't call Maya.
      await prisma.order.update({ where: { id: order.id }, data: { status: 'canceled', canceledBy: 'system', canceledAt: new Date() } });
      await prisma.marketOrder.update({ where: { id: order.marketOrderId }, data: { status: 'canceled', canceledBy: 'system', canceledAt: new Date() } });
      await prisma.orderPayment.update({ where: { marketOrderId: order.marketOrderId }, data: { status: 'expired', expiredAt: new Date() } });
      maya.pay(maya.last().id);

      await signed({ id: maya.last().id, isPaid: true, status: 'PAYMENT_SUCCESS', amount: '1315', currency: 'PHP' });

      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('canceled');
      expect((await payment(order.id)).status).toBe('paid');
      expect(await emails('staff_alert')).toMatchObject([{ payload: { reason: 'late_payment', orderNumbers: ['MKT-0001'] } }]);
      // Owed back in full, for staff to record (05 §5.4).
      expect(await prisma.orderRefund.findMany()).toMatchObject([{ kind: 'late_payment', status: 'due' }]);
      expect((await prisma.orderRefund.findFirstOrThrow()).amount.toFixed(2)).toBe('1315.00');
    });
  });
});
