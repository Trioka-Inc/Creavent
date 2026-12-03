import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { OutboxService } from '../../src/notifications/outbox.service.js';
import { runPaymentJobs } from '../../src/order-payments/checkout.js';
import { MAYA } from '../../src/order-payments/payments.service.js';
import { expireOrders } from '../../src/orders/expire-orders.js';
import { PublicRefreshService } from '../../src/public/public-refresh.service.js';
import { createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createUser } from './factories.js';
import { FakeMaya } from './fake-maya.js';
import { addBooth, createConsumer, createLiveMarket, type Booth, type LiveMarket } from './orders.js';

// One basket across every booth at a market (docs/event-shop/05-multi-booth-basket.md §5, §6, §11).
describe('market orders', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let maya: FakeMaya;
  let market: LiveMarket;
  let second: Booth;
  let third: Booth;
  let consumer: Awaited<ReturnType<typeof createConsumer>>;
  const env = { cutoff: process.env.ORDER_CUTOFF_MINUTES, provider: process.env.DELIVERY_PROVIDER };

  beforeAll(() => {
    prisma = createTestPrisma();
    process.env.ORDER_CUTOFF_MINUTES = '0';
    // staff_maxim waits for staff, so a delivery stays where the test puts it.
    process.env.DELIVERY_PROVIDER = 'staff_maxim';
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    maya = new FakeMaya();
    app = await createTestApp(undefined, { maya });
    vi.spyOn(app.get(PublicRefreshService), 'refresh').mockResolvedValue();
    market = await createLiveMarket(prisma);
    second = await addBooth(prisma, market, { slot: 1, shopName: 'Thrift Tita', product: { name: 'Rattan bag', price: 300 } });
    third = await addBooth(prisma, market, { slot: 2, shopName: "Kape't Kahoy", product: { name: 'Wooden tray', price: 200 } });
    consumer = await createConsumer(prisma);
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    process.env.ORDER_CUTOFF_MINUTES = env.cutoff;
    process.env.DELIVERY_PROVIDER = env.provider;
    await prisma.$disconnect();
  });

  const shopper = () => signInAs(app, consumer.user.email);
  const all = () => [
    { productId: market.products[0].id, quantity: 1, unitPrice: 450 },
    { productId: second.product.id, quantity: 2, unitPrice: 300 },
    { productId: third.product.id, quantity: 1, unitPrice: 200 },
  ];
  const place = async (items = all()) => (await shopper()).post(`/api/events/${market.event.slug}/orders`).send({ addressId: consumer.address.id, items, deliveryFee: 65 });
  const placed = async (items = all()) => {
    const res = await place(items);
    expect(res.status).toBe(201);
    return res.body as { id: string; booths: { orderNumber: string; shopName: string }[] };
  };
  const boothOrder = (marketOrderId: string, vendorProfileId: string) => prisma.order.findFirstOrThrow({ where: { marketOrderId, vendorProfileId } });
  const answer = async (marketOrderId: string, booth: { vendor: { user: { email: string }; profile: { id: string } } }, verb: 'accept' | 'decline' | 'cancel') => {
    const order = await boothOrder(marketOrderId, booth.vendor.profile.id);
    const body = verb === 'decline' ? { reason: 'out_of_stock' } : verb === 'cancel' ? { reason: 'Accepted by mistake' } : {};
    return (await signInAs(app, booth.vendor.user.email)).post(`/api/vendor/orders/${order.id}/${verb}`).send(body);
  };
  const view = async (id: string) => (await (await shopper()).get(`/api/orders/${id}`)).body;
  const marketOrder = (id: string) => prisma.marketOrder.findUniqueOrThrow({ where: { id }, include: { orders: true, payment: { include: { refunds: true } }, deliveries: true } });

  describe('placing', () => {
    it('places one market order with one booth order per booth, and one delivery fee', async () => {
      const res = await place();

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ number: 'MKT-0001', status: 'waiting', deliveryFee: 65, subtotal: 1250, total: 1315 });
      expect(res.body.booths.map((b: { shopName: string; subtotal: number }) => `${b.shopName} ${b.subtotal}`).sort()).toEqual(["Kape't Kahoy 200", "Lola's Ukay 450", 'Thrift Tita 600']);
      const row = await marketOrder(res.body.id);
      expect(row.orders).toHaveLength(3);
      expect(new Set(row.orders.map((o) => o.acceptBy.getTime()))).toEqual(new Set([row.acceptBy.getTime()]));
    });

    it('has no cap on booths: the same fee as one booth to the same address', async () => {
      const one = await (await shopper()).post(`/api/events/${market.event.slug}/orders/quote`).send({ addressId: consumer.address.id, items: all().slice(0, 1).map(({ productId, quantity }) => ({ productId, quantity })) });
      const three = await (await shopper()).post(`/api/events/${market.event.slug}/orders/quote`).send({ addressId: consumer.address.id, items: all().map(({ productId, quantity }) => ({ productId, quantity })) });
      expect(three.status).toBe(200);
      expect(three.body.delivery.fee).toBe(one.body.delivery.fee);
      expect(three.body.booths).toHaveLength(3);
      expect(three.body).toMatchObject({ subtotal: 1250, total: 1315 });
    });

    it('refuses the whole basket when one booth is not taking orders, naming it', async () => {
      await prisma.vendorProfile.update({ where: { id: second.vendor.profile.id }, data: { ordersEnabledAt: null } });
      const res = await place();
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/Thrift Tita isn't taking orders/);
      expect(await prisma.marketOrder.count()).toBe(0);
      expect(await prisma.order.count()).toBe(0);
    });

    it("refuses a booth's own vendor buying from their booth, even in a basket with others", async () => {
      const browser = await signInAs(app, second.vendor.user.email);
      await prisma.user.update({ where: { id: second.vendor.user.id }, data: { phone: '+639000000009' } });
      await prisma.deliveryAddress.create({ data: { ...(await prisma.deliveryAddress.findUniqueOrThrow({ where: { id: consumer.address.id } })), id: undefined, userId: second.vendor.user.id } });
      const address = await prisma.deliveryAddress.findFirstOrThrow({ where: { userId: second.vendor.user.id } });
      const res = await browser.post(`/api/events/${market.event.slug}/orders`).send({ addressId: address.id, items: all(), deliveryFee: 65 });
      expect(res.status).toBe(403);
    });
  });

  describe('opening payment', () => {
    it('waits while any booth is still answering', async () => {
      const { id } = await placed();
      await answer(id, market, 'accept');
      await answer(id, second, 'accept');
      expect((await view(id)).status).toBe('waiting');
      expect((await marketOrder(id)).payment).toBeNull();
    });

    it('opens as soon as every booth has answered, for the accepted booths plus one fee', async () => {
      const { id } = await placed();
      await answer(id, market, 'accept');
      await answer(id, second, 'decline');
      expect((await answer(id, third, 'accept')).status).toBe(200);

      const row = await marketOrder(id);
      expect(row.status).toBe('awaiting_payment');
      expect(Number(row.payment!.amount)).toBe(450 + 200 + 65);
      expect(row.payBy!.getTime() - row.paymentOpenedAt!.getTime()).toBe(10 * 60_000);
      const body = await view(id);
      expect(body).toMatchObject({ status: 'awaiting_payment', total: 715, canPay: true });
      expect(body.booths.find((b: { shopName: string }) => b.shopName === 'Thrift Tita')).toMatchObject({ status: 'declined', declineReason: 'out_of_stock' });
      const payable = await prisma.emailNotification.findMany({ where: { type: 'market_order_payable' } });
      expect(payable.map((e) => e.toEmail)).toEqual([consumer.user.email]);
      // The booth answers fold into that one email.
      expect(await prisma.emailNotification.count({ where: { type: { in: ['order_accepted', 'order_declined'] } } })).toBe(0);
    });

    it('opens when the 5 minutes run out, without the booth that did not answer', async () => {
      const { id } = await placed();
      await answer(id, market, 'accept');
      await answer(id, second, 'accept');
      await prisma.marketOrder.update({ where: { id }, data: { acceptBy: new Date(Date.now() - 1000) } });
      await prisma.order.updateMany({ where: { marketOrderId: id }, data: { acceptBy: new Date(Date.now() - 1000) } });

      await expireOrders(prisma, app.get(OutboxService));

      const row = await marketOrder(id);
      expect(row.status).toBe('awaiting_payment');
      expect(row.orders.find((o) => o.vendorProfileId === third.vendor.profile.id)!.status).toBe('expired');
      expect(Number(row.payment!.amount)).toBe(450 + 600 + 65);
    });

    it('ends unfulfilled when no booth accepts, with nothing to pay', async () => {
      const { id } = await placed();
      await answer(id, market, 'decline');
      await answer(id, second, 'decline');
      await answer(id, third, 'decline');
      const body = await view(id);
      expect(body).toMatchObject({ status: 'unfulfilled', canPay: false, payment: null });
      expect(await prisma.emailNotification.count({ where: { type: 'market_order_unfulfilled' } })).toBe(1);
    });

    it('opens once when the last two booths answer at the same moment', async () => {
      const { id } = await placed();
      await answer(id, market, 'accept');
      const results = await Promise.all([answer(id, second, 'accept'), answer(id, third, 'accept')]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      const row = await marketOrder(id);
      expect(row.status).toBe('awaiting_payment');
      expect(await prisma.orderPayment.count({ where: { marketOrderId: id } })).toBe(1);
      expect(await prisma.emailNotification.count({ where: { type: 'market_order_payable' } })).toBe(1);
    });
  });

  describe('before payment', () => {
    it('lowers the total when an accepted booth cancels, ending an open checkout first', async () => {
      const { id } = await placed();
      for (const b of [market, second, third]) await answer(id, b, 'accept');
      expect((await (await shopper()).post(`/api/orders/${id}/pay`)).status).toBe(200);
      const checkout = maya.last();

      expect((await answer(id, second, 'cancel')).status).toBe(200);

      expect(checkout.status).toBe('PAYMENT_CANCELLED');
      const row = await marketOrder(id);
      expect(row.status).toBe('awaiting_payment');
      expect(Number(row.payment!.amount)).toBe(450 + 200 + 65);
      // The next Pay makes a new checkout for the new amount.
      expect((await (await shopper()).post(`/api/orders/${id}/pay`)).status).toBe(200);
      expect(maya.last().input.totalAmount).toBe('715.00');
    });

    it('ends unfulfilled when the last accepted booth cancels', async () => {
      const { id } = await placed();
      await answer(id, market, 'accept');
      await answer(id, second, 'decline');
      await answer(id, third, 'decline');
      await answer(id, market, 'cancel');
      const row = await marketOrder(id);
      expect(row.status).toBe('unfulfilled');
      expect(row.payment!.status).toBe('expired');
    });

    it('lets the shopper cancel the whole order, never one booth', async () => {
      const { id } = await placed();
      await answer(id, market, 'accept');
      const res = await (await shopper()).post(`/api/orders/${id}/cancel`);
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('canceled');
      const row = await marketOrder(id);
      expect(row.orders.map((o) => o.status)).toEqual(['canceled', 'canceled', 'canceled']);
      expect(row.canceledBy).toBe('consumer');
    });
  });

  describe('after payment', () => {
    async function paidOrder() {
      const { id } = await placed();
      for (const b of [market, second, third]) await answer(id, b, 'accept');
      await (await shopper()).post(`/api/orders/${id}/pay`);
      maya.pay(maya.last().id);
      await runPaymentJobs({ prisma, outbox: app.get(OutboxService), maya: app.get(MAYA) });
      return id;
    }

    it('pays every accepted booth and books one delivery for all of them', async () => {
      const id = await paidOrder();
      const row = await marketOrder(id);
      expect(row.status).toBe('paid');
      expect(row.orders.map((o) => o.status)).toEqual(['paid', 'paid', 'paid']);
      expect(row.deliveries).toHaveLength(1);
      expect(Number(row.deliveries[0]!.quoteAmount)).toBe(65);
      // One receipt for the shopper, one email for each vendor.
      const paid = await prisma.emailNotification.findMany({ where: { type: 'order_paid' } });
      expect(paid.filter((e) => e.toEmail === consumer.user.email)).toHaveLength(1);
      expect(paid).toHaveLength(4);
    });

    it("refunds one booth that can't hand over, and the delivery carries on for the rest", async () => {
      const id = await paidOrder();
      const order = await boothOrder(id, second.vendor.profile.id);
      const res = await (await signInAs(app, second.vendor.user.email)).post(`/api/vendor/orders/${order.id}/cannot-hand-over`).send({ reason: 'Just sold at the booth' });

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('failed');
      const row = await marketOrder(id);
      expect(row.status).toBe('paid');
      expect(row.deliveries[0]!.status).toBe('needs_staff');
      expect(row.payment!.refunds.map((r) => [r.kind, Number(r.amount), r.status, r.orderId])).toEqual([['booth_failed', 600, 'due', order.id]]);
      const body = await view(id);
      expect(body.booths.find((b: { shopName: string }) => b.shopName === 'Thrift Tita')).toMatchObject({ status: 'failed', refund: { amount: 600, status: 'due' } });
      // The shopper's email names the order they know: the market order's number (05 §8.2).
      const sent = await prisma.emailNotification.findMany({ where: { type: 'order_failed', relatedEntityId: order.id } });
      const toShopper = sent.find((e) => (e.payload as { audience: string }).audience === 'consumer')!;
      expect(toShopper.payload).toMatchObject({ orderNumber: body.number, refund: '₱600' });
    });

    it("shows the rider only to the booths the rider collects from, never to one that declined or dropped out", async () => {
      const { id } = await placed();
      await answer(id, market, 'accept');
      await answer(id, second, 'accept');
      await answer(id, third, 'decline');
      await (await shopper()).post(`/api/orders/${id}/pay`);
      maya.pay(maya.last().id);
      await runPaymentJobs({ prisma, outbox: app.get(OutboxService), maya: app.get(MAYA) });
      await prisma.delivery.updateMany({ where: { marketOrderId: id }, data: { status: 'rider_assigned', riderName: 'Juan D.', riderPhone: '+639000000009', vehiclePlate: 'ABC 1234', riderAssignedAt: new Date() } });
      const failed = await boothOrder(id, second.vendor.profile.id);
      await (await signInAs(app, second.vendor.user.email)).post(`/api/vendor/orders/${failed.id}/cannot-hand-over`).send({ reason: 'Sold out' });

      const card = async (booth: typeof market | typeof second, orderId: string) => (await (await signInAs(app, booth.vendor.user.email)).get(`/api/vendor/orders/${orderId}`)).body;
      expect((await card(market, (await boothOrder(id, market.vendor.profile.id)).id)).delivery).toMatchObject({ riderName: 'Juan D.' });
      expect((await card(second, failed.id)).delivery).toBeNull();
      expect((await card(third, (await boothOrder(id, third.vendor.profile.id)).id)).delivery).toBeNull();
    });

    it('refuses can-not-hand-over once the rider has the order', async () => {
      const id = await paidOrder();
      await prisma.delivery.updateMany({ where: { marketOrderId: id }, data: { status: 'picked_up', pickedUpAt: new Date() } });
      const order = await boothOrder(id, second.vendor.profile.id);
      const res = await (await signInAs(app, second.vendor.user.email)).post(`/api/vendor/orders/${order.id}/cannot-hand-over`).send({ reason: 'Gone' });
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('The rider already has this order');
    });

    it('fails the market order and refunds the fee too when every booth fails', async () => {
      const id = await paidOrder();
      for (const b of [market, second, third]) {
        const order = await boothOrder(id, b.vendor.profile.id);
        await (await signInAs(app, b.vendor.user.email)).post(`/api/vendor/orders/${order.id}/cannot-hand-over`).send({ reason: 'Sold out' });
      }
      const row = await marketOrder(id);
      expect(row.status).toBe('failed');
      expect(row.deliveries[0]!.status).toBe('canceled');
      const refunds = row.payment!.refunds;
      expect(refunds.reduce((sum, r) => sum + Number(r.amount), 0)).toBe(1315);
      expect(refunds.find((r) => r.orderId === null)).toMatchObject({ kind: 'delivery_failed' });
    });

    it('refunds everything still paid, fee included, when staff close a failed delivery', async () => {
      const id = await paidOrder();
      const admin = await createUser(prisma, { isAdmin: true });
      const staff = await signInAs(app, admin.email);
      const order = await boothOrder(id, third.vendor.profile.id);
      expect((await staff.post(`/api/admin/orders/${id}/booths/${order.id}/fail`).send({ reason: 'Booth closed early' })).status).toBe(200);
      const delivery = (await marketOrder(id)).deliveries[0]!;
      expect((await staff.post(`/api/admin/deliveries/${delivery.id}/actions`).send({ action: 'fail', from: 'needs_staff', note: 'No rider found' })).status).toBe(200);

      const row = await marketOrder(id);
      expect(row.status).toBe('failed');
      expect(row.orders.map((o) => o.status)).toEqual(['failed', 'failed', 'failed']);
      const refunds = row.payment!.refunds.map((r) => [r.kind, Number(r.amount)]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      expect(refunds).toEqual([['booth_failed', 200], ['delivery_failed', 450 + 600 + 65]]);

      // Staff record each refund (a record only, test mode).
      const due = await staff.get('/api/admin/refunds');
      expect(due.status).toBe(200);
      expect(due.body.refunds).toHaveLength(2);
      for (const r of due.body.refunds) expect((await staff.post(`/api/admin/refunds/${r.id}/record`).send({ note: 'Refunded in the Maya sandbox' })).status).toBe(200);
      expect((await prisma.orderPayment.findFirstOrThrow({ where: { marketOrderId: id } })).status).toBe('refunded');
    });

    it('completes every paid booth order when the delivery arrives', async () => {
      const id = await paidOrder();
      const order = await boothOrder(id, second.vendor.profile.id);
      await (await signInAs(app, second.vendor.user.email)).post(`/api/vendor/orders/${order.id}/cannot-hand-over`).send({ reason: 'Sold out' });
      const admin = await createUser(prisma, { isAdmin: true });
      const staff = await signInAs(app, admin.email);
      const delivery = (await marketOrder(id)).deliveries[0]!;
      for (const step of [
        { action: 'book', from: 'needs_staff', externalRef: 'MX-1', fareAmount: 70 },
        { action: 'assign_rider', from: 'booked', riderName: 'Jun', riderPhone: '+639000000077', vehiclePlate: 'ABC 123' },
        { action: 'pick_up', from: 'rider_assigned' },
        { action: 'deliver', from: 'picked_up' },
      ]) {
        expect((await staff.post(`/api/admin/deliveries/${delivery.id}/actions`).send(step)).status).toBe(200);
      }
      const row = await marketOrder(id);
      expect(row.status).toBe('completed');
      expect(row.orders.map((o) => o.status).sort()).toEqual(['completed', 'completed', 'failed']);
    });

    it('lists every booth to collect from on the staff delivery card', async () => {
      const id = await paidOrder();
      const admin = await createUser(prisma, { isAdmin: true });
      const delivery = (await marketOrder(id)).deliveries[0]!;
      const res = await (await signInAs(app, admin.email)).get(`/api/admin/deliveries/${delivery.id}`);
      expect(res.body.stops.map((s: { shopName: string; slotLabel: string }) => `${s.slotLabel} ${s.shopName}`)).toEqual(["A-01 (Main walkway) Lola's Ukay", 'A-02 (Main walkway) Thrift Tita', "B-01 (Entrance) Kape't Kahoy"]);
      // Each stop names its booth order, so staff can close that booth as failed from the card (05 §7.4).
      const booths = (await marketOrder(id)).orders;
      expect(res.body.stops.map((s: { orderId: string }) => s.orderId).sort()).toEqual(booths.map((o) => o.id).sort());
    });
  });

  it('opens a market order from the id of one of its booth orders', async () => {
    const { id } = await placed();
    const order = await boothOrder(id, market.vendor.profile.id);
    const res = await (await shopper()).get(`/api/orders/${order.id}`);
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(id);
  });
});
