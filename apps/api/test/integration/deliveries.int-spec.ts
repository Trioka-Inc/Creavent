import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { OutboxService } from '../../src/notifications/outbox.service.js';
import { changeOrderStatus } from '../../src/orders/order-status.js';
import { PublicRefreshService } from '../../src/public/public-refresh.service.js';
import { agent, createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createOrganizer, createUser } from './factories.js';
import { FakeMaya } from './fake-maya.js';
import { createConsumer, createLiveMarket, createOrder, type LiveMarket } from './orders.js';

const STALE = 'This delivery changed. Reload to see the latest.';

// B6, delivery booked by staff in the Maxim app (docs/event-shop/00-overview.md §4; 01-data-and-api.md §3.2, §3.4,
// §5.7, §7, §9.1; 02 P8, P9; 03-payments-and-delivery.md §3.3, §4).
describe('deliveries (staff_maxim)', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let maya: FakeMaya;
  let market: LiveMarket;
  let consumer: Awaited<ReturnType<typeof createConsumer>>;
  let admin: Awaited<ReturnType<typeof createUser>>;
  const cutoff = process.env.ORDER_CUTOFF_MINUTES;
  const provider = process.env.DELIVERY_PROVIDER;

  beforeAll(() => {
    prisma = createTestPrisma();
    process.env.ORDER_CUTOFF_MINUTES = '0';
    // The test courier is the default since B8; these are staff's steps for a Maxim delivery.
    process.env.DELIVERY_PROVIDER = 'staff_maxim';
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    maya = new FakeMaya();
    app = await createTestApp(undefined, { maya });
    vi.spyOn(app.get(PublicRefreshService), 'refresh').mockResolvedValue();
    market = await createLiveMarket(prisma);
    consumer = await createConsumer(prisma);
    admin = await createUser(prisma, { isAdmin: true, fullName: 'Glenn Staff' });
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    process.env.ORDER_CUTOFF_MINUTES = cutoff;
    if (provider === undefined) delete process.env.DELIVERY_PROVIDER;
    else process.env.DELIVERY_PROVIDER = provider;
    await prisma.$disconnect();
  });

  const emails = (type: string) => prisma.emailNotification.findMany({ where: { type: type as never }, orderBy: { toEmail: 'asc' } });
  const staff = () => signInAs(app, admin.email);

  // An accepted order, paid through the API: Pay, Maya says paid, the consumer's check applies it.
  async function paidOrder() {
    const order = await createOrder(prisma, market, consumer.user.id, { status: 'accepted' });
    const shopper = await signInAs(app, consumer.user.email);
    expect((await shopper.post(`/api/orders/${order.id}/pay`)).status).toBe(200);
    maya.pay(maya.last().id, 'card');
    expect((await shopper.post(`/api/orders/${order.id}/payment/check`)).body.status).toBe('paid');
    const delivery = await prisma.delivery.findFirstOrThrow({ where: { orderId: order.id } });
    return { order, delivery, shopper };
  }

  async function act(browser: Awaited<ReturnType<typeof staff>>, deliveryId: string, body: Record<string, unknown>) {
    return browser.post(`/api/admin/deliveries/${deliveryId}/actions`).send(body);
  }

  const book = { action: 'book', from: 'needs_staff', externalRef: 'MX-48213', fareAmount: 82.5 };
  const rider = { action: 'assign_rider', from: 'booked', riderName: 'Juan D.', riderPhone: '0900 000 0009', vehiclePlate: 'abc 1234' };

  describe('a paid order', () => {
    it('becomes a staff_maxim delivery for the fee charged, waiting for staff, logged, with one to_book alert', async () => {
      const { order, delivery } = await paidOrder();

      expect(delivery).toMatchObject({ provider: 'staff_maxim', status: 'needs_staff', externalRef: null, fareAmount: null });
      expect(delivery.quoteAmount!.toFixed(2)).toBe('65.00');
      const log = await prisma.deliveryEvent.findMany({ where: { deliveryId: delivery.id }, orderBy: { createdAt: 'asc' } });
      expect(log).toMatchObject([
        { kind: 'job', fromStatus: null, toStatus: 'pending', actorUserId: null, note: 'Created on payment' },
        { kind: 'job', fromStatus: 'pending', toStatus: 'needs_staff', actorUserId: null },
      ]);
      const [alert, ...more] = await emails('staff_alert');
      expect(more).toEqual([]);
      expect(alert).toMatchObject({ toEmail: admin.email, relatedEntityId: order.id, payload: { reason: 'to_book', orderNumbers: ['ORD-0001'], url: `http://localhost:3100/admin/deliveries/${delivery.id}` } });
      // No audit row: no person paid it into needs_staff (01 §3.1).
      expect(await prisma.auditLog.count({ where: { entityType: 'delivery' } })).toBe(0);
    });

    it('shows the consumer "booking a rider" with no provider, reference or fare, and the vendor the same delivery', async () => {
      const { order, shopper } = await paidOrder();

      const mine = await shopper.get(`/api/orders/${order.id}`);
      expect(mine.body.delivery).toEqual({ status: 'needs_staff', riderName: null, riderPhone: null, vehiclePlate: null, riderAssignedAt: null, pickedUpAt: null, deliveredAt: null });
      expect(JSON.stringify(mine.body)).not.toMatch(/staff_maxim|externalRef|fareAmount|quoteAmount/);
      const vendor = await (await signInAs(app, market.vendor.user.email)).get(`/api/vendor/orders/${order.id}`);
      expect(vendor.body.delivery).toEqual({ status: 'needs_staff', riderName: null, riderPhone: null, vehiclePlate: null, riderAssignedAt: null });
    });
  });

  describe('the staff console', () => {
    it('lists deliveries that need staff, the earliest paid first, and those in progress, with counts', async () => {
      const first = await paidOrder();
      const second = await paidOrder();
      const browser = await staff();
      await prisma.order.update({ where: { id: second.order.id }, data: { paidAt: new Date(Date.now() - 60_000) } });

      const needs = await browser.get('/api/admin/deliveries?view=needs_staff');
      expect(needs.status).toBe(200);
      expect(needs.body).toMatchObject({ serverTime: expect.any(String), counts: { needsStaff: 2, active: 0 } });
      expect(needs.body.deliveries.map((d: { id: string }) => d.id)).toEqual([second.delivery.id, first.delivery.id]);
      expect(needs.body.deliveries[0]).toEqual({
        id: second.delivery.id,
        status: 'needs_staff',
        provider: 'staff_maxim',
        lastError: null,
        riderName: null,
        dropoffBarangay: 'Matina Crossing',
        order: { id: second.order.id, number: 'ORD-0002', paidAt: expect.any(String), shopName: "Lola's Ukay", slotLabel: 'A-01', eventName: market.event.name },
      });

      await act(browser, first.delivery.id, book);
      const active = await browser.get('/api/admin/deliveries?view=active');
      expect(active.body.counts).toEqual({ needsStaff: 1, active: 1 });
      expect(active.body.deliveries).toMatchObject([{ id: first.delivery.id, status: 'booked' }]);
    });

    it('gives one delivery with both snapshots to copy, the items, the fee charged and the log', async () => {
      const { order, delivery } = await paidOrder();

      const res = await (await staff()).get(`/api/admin/deliveries/${delivery.id}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: delivery.id,
        status: 'needs_staff',
        provider: 'staff_maxim',
        quoteAmount: 65,
        order: { id: order.id, number: 'ORD-0001', subtotal: 1250, deliveryFee: 65, deliveryDistanceKm: 3.46, failReason: null, items: [{ name: 'Denim jacket', quantity: 1 }, { name: 'Vintage tote', quantity: 1 }] },
        pickup: { shopName: "Lola's Ukay", vendorName: 'Lola Reyes', vendorPhone: '+639000000002', slotLabel: 'A-01' },
        dropoff: { recipientName: 'Ana Reyes', phone: '+639000000003', landmark: 'Beside the green gate', latitude: 7.06, longitude: 125.59, mapsUrl: expect.stringContaining('7.06%2C125.59') },
        events: [
          { fromStatus: null, toStatus: 'pending', actorName: null, note: 'Created on payment' },
          { fromStatus: 'pending', toStatus: 'needs_staff', actorName: null },
        ],
      });
    });
  });

  describe('staff steps (03 §4.4)', () => {
    it('book, rider, picked up and delivered: the order completes, with each email, audit row and log entry', async () => {
      const { order, delivery, shopper } = await paidOrder();
      const browser = await staff();

      const booked = await act(browser, delivery.id, book);
      expect(booked.status).toBe(200);
      expect(booked.body).toMatchObject({ status: 'booked', externalRef: 'MX-48213', fareAmount: 82.5, bookedAt: expect.any(String) });
      expect(await emails('delivery_rider_assigned')).toEqual([]);

      const assigned = await act(browser, delivery.id, rider);
      expect(assigned.body).toMatchObject({ status: 'rider_assigned', riderName: 'Juan D.', riderPhone: '+639000000009', vehiclePlate: 'ABC 1234' });
      const riderEmails = await emails('delivery_rider_assigned');
      expect(riderEmails.map((e) => [e.toEmail, (e.payload as { audience: string }).audience])).toEqual(
        expect.arrayContaining([
          [consumer.user.email, 'consumer'],
          [market.vendor.user.email, 'vendor'],
        ]),
      );
      expect(riderEmails).toHaveLength(2);
      expect(riderEmails[0]!.payload).toMatchObject({ orderNumber: 'ORD-0001', riderName: 'Juan D.', vehiclePlate: 'ABC 1234' });
      expect(JSON.stringify(riderEmails.map((e) => e.payload))).not.toMatch(/9000000009|0900/);
      const mine = await shopper.get(`/api/orders/${order.id}`);
      expect(mine.body.delivery).toMatchObject({ status: 'rider_assigned', riderName: 'Juan D.', riderPhone: '+639000000009', vehiclePlate: 'ABC 1234', riderAssignedAt: expect.any(String) });
      const vendorView = await (await signInAs(app, market.vendor.user.email)).get(`/api/vendor/orders/${order.id}`);
      expect(vendorView.body.delivery).toEqual({ status: 'rider_assigned', riderName: 'Juan D.', riderPhone: '+639000000009', vehiclePlate: 'ABC 1234', riderAssignedAt: expect.any(String) });

      expect((await act(browser, delivery.id, { action: 'pick_up', from: 'rider_assigned' })).body.status).toBe('picked_up');
      expect((await emails('delivery_picked_up')).map((e) => e.toEmail)).toEqual([consumer.user.email]);

      const delivered = await act(browser, delivery.id, { action: 'deliver', from: 'picked_up' });
      expect(delivered.body).toMatchObject({ status: 'delivered', deliveredAt: expect.any(String) });
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(row.status).toBe('completed');
      expect(row.completedAt).not.toBeNull();
      expect((await emails('order_completed')).map((e) => (e.payload as { audience: string }).audience).sort()).toEqual(['consumer', 'vendor']);
      expect((await shopper.get(`/api/orders/${order.id}`)).body).toMatchObject({ status: 'completed', delivery: { status: 'delivered', deliveredAt: expect.any(String), riderPhone: null } });

      const audit = await prisma.auditLog.findMany({ where: { actorUserId: admin.id }, orderBy: [{ createdAt: 'asc' }, { action: 'asc' }] });
      expect(audit.map((a) => [a.action, a.entityType, a.changes])).toEqual([
        ['delivery.book', 'delivery', { status: { from: 'needs_staff', to: 'booked' } }],
        ['delivery.assign_rider', 'delivery', { status: { from: 'booked', to: 'rider_assigned' } }],
        ['delivery.pick_up', 'delivery', { status: { from: 'rider_assigned', to: 'picked_up' } }],
        ['delivery.deliver', 'delivery', { status: { from: 'picked_up', to: 'delivered' } }],
        ['order.complete', 'order', { status: { from: 'paid', to: 'completed' } }],
      ]);
      const log = await prisma.deliveryEvent.findMany({ where: { deliveryId: delivery.id, kind: 'staff_action' }, orderBy: { createdAt: 'asc' } });
      expect(log).toMatchObject([
        { fromStatus: 'needs_staff', toStatus: 'booked', actorUserId: admin.id, payload: { externalRef: 'MX-48213', fareAmount: '82.50' } },
        { fromStatus: 'booked', toStatus: 'rider_assigned', actorUserId: admin.id, payload: { riderName: 'Juan D.', riderPhone: '+639000000009', vehiclePlate: 'ABC 1234' } },
        { fromStatus: 'rider_assigned', toStatus: 'picked_up', actorUserId: admin.id },
        { fromStatus: 'picked_up', toStatus: 'delivered', actorUserId: admin.id },
      ]);
    });

    it('refuses a Maxim reference already on another delivery', async () => {
      const first = await paidOrder();
      const second = await paidOrder();
      const browser = await staff();
      await act(browser, first.delivery.id, book);

      const res = await act(browser, second.delivery.id, book);

      expect(res).toMatchObject({ status: 409, body: { message: 'This Maxim reference is already on another delivery' } });
      expect((await prisma.delivery.findUniqueOrThrow({ where: { id: second.delivery.id } })).status).toBe('needs_staff');
    });

    it('takes a plate-less rider, for a courier on foot or on a bicycle', async () => {
      const { delivery } = await paidOrder();
      const browser = await staff();
      await act(browser, delivery.id, book);

      const res = await act(browser, delivery.id, { ...rider, vehiclePlate: '' });

      expect(res.body).toMatchObject({ status: 'rider_assigned', vehiclePlate: null });
    });

    it('refuses a step on a delivery that changed since the page loaded, and a step out of order', async () => {
      const { delivery } = await paidOrder();
      const browser = await staff();
      expect((await act(browser, delivery.id, book)).status).toBe(200);

      const again = await act(browser, delivery.id, { ...book, externalRef: 'MX-99999' });
      expect(again).toMatchObject({ status: 409, body: { message: STALE } });
      expect((await act(browser, delivery.id, { action: 'fail', from: 'needs_staff', note: 'No rider found' })).status).toBe(409);
      expect((await act(browser, delivery.id, { action: 'deliver', from: 'booked' })).status).toBe(409);
      expect((await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).externalRef).toBe('MX-48213');
    });

    it('sends a delivery back to booking with the reason, without an email, and books it again with a new rider', async () => {
      const { order, delivery, shopper } = await paidOrder();
      const browser = await staff();
      await act(browser, delivery.id, book);
      await act(browser, delivery.id, rider);

      const back = await act(browser, delivery.id, { action: 'take_over', from: 'rider_assigned', note: 'Rider canceled' });

      expect(back.body).toMatchObject({ status: 'needs_staff', lastError: 'Rider canceled' });
      expect(await emails('staff_alert')).toHaveLength(1);
      // Both sides see a delivery problem: a rider was assigned, and is gone (02 P8). The rider's name, number
      // and plate are no longer shown to anyone but staff.
      const gone = { status: 'needs_staff', riderName: null, riderPhone: null, vehiclePlate: null, riderAssignedAt: expect.any(String) };
      expect((await shopper.get(`/api/orders/${order.id}`)).body.delivery).toMatchObject(gone);
      expect((await (await signInAs(app, market.vendor.user.email)).get(`/api/vendor/orders/${order.id}`)).body.delivery).toEqual(gone);
      const rebooked = await act(browser, delivery.id, { ...book, externalRef: 'MX-48299' });
      expect(rebooked.body).toMatchObject({ status: 'booked', externalRef: 'MX-48299', lastError: null, riderName: null, riderPhone: null, vehiclePlate: null, riderAssignedAt: null });
      expect((await prisma.auditLog.findFirstOrThrow({ where: { action: 'delivery.hand_to_staff' } })).reason).toBe('Rider canceled');
    });

    it('never sends a delivery back to booking after pickup: the goods are with the rider, so it closes as failed', async () => {
      const { delivery } = await paidOrder();
      const browser = await staff();
      await act(browser, delivery.id, book);
      await act(browser, delivery.id, rider);
      await act(browser, delivery.id, { action: 'pick_up', from: 'rider_assigned' });

      expect((await act(browser, delivery.id, { action: 'take_over', from: 'picked_up', note: 'Rider lost' })).status).toBe(409);
    });

    it('closes the delivery and the order as failed with the reason, and emails both sides', async () => {
      const { order, delivery, shopper } = await paidOrder();

      const res = await act(await staff(), delivery.id, { action: 'fail', from: 'needs_staff', note: 'No rider found' });

      expect(res.body).toMatchObject({ status: 'failed', lastError: 'No rider found', failedAt: expect.any(String), order: { failReason: 'No rider found' } });
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payment: true } });
      expect(row).toMatchObject({ status: 'failed', failReason: 'No rider found', failedAt: expect.any(Date) });
      // The test payment stays paid until staff record a refund (01 §3.3).
      expect(row.payment!.status).toBe('paid');
      const sent = await emails('order_failed');
      expect(sent.map((e) => [(e.payload as { audience: string }).audience, (e.payload as { reason: string }).reason])).toEqual(
        expect.arrayContaining([
          ['consumer', 'No rider found'],
          ['vendor', 'No rider found'],
        ]),
      );
      expect(sent).toHaveLength(2);
      expect((await prisma.auditLog.findMany({ where: { actorUserId: admin.id }, orderBy: [{ createdAt: 'asc' }, { action: 'asc' }] })).map((a) => [a.action, a.reason])).toEqual([
        ['delivery.fail', 'No rider found'],
        ['order.fail', 'No rider found'],
      ]);
      expect((await shopper.get(`/api/orders/${order.id}`)).body).toMatchObject({ status: 'failed', failReason: 'No rider found', delivery: { status: 'failed' } });
    });

    it('validates what staff type (400)', async () => {
      const { delivery } = await paidOrder();
      const browser = await staff();

      for (const bad of [
        { ...book, externalRef: '' },
        { ...book, externalRef: 'M'.repeat(61) },
        { ...book, fareAmount: 0 },
        { ...book, fareAmount: -5 },
        { ...book, fareAmount: 82.555 },
        { ...book, fareAmount: '82.50' },
        { ...book, from: 'somewhere' },
        { action: 'fail', from: 'needs_staff', note: '' },
        { action: 'take_over', from: 'needs_staff' },
        { action: 'cancel', from: 'needs_staff', note: 'x' },
      ]) {
        expect((await act(browser, delivery.id, bad)).status, JSON.stringify(bad)).toBe(400);
      }
      await act(browser, delivery.id, book);
      for (const bad of [{ ...rider, riderPhone: '12345' }, { ...rider, riderName: ' ' }, { ...rider, vehiclePlate: 'P'.repeat(21) }]) {
        expect((await act(browser, delivery.id, bad)).status, JSON.stringify(bad)).toBe(400);
      }
      expect((await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe('booked');
    });
  });

  describe('who can see and change a delivery', () => {
    it('is for admins only: 401 signed out, 403 for the consumer, the vendor and an organizer, 404 for an unknown id', async () => {
      const { delivery } = await paidOrder();
      const organizer = await createOrganizer(prisma);
      const unknown = '0d000000-0000-4000-8000-000000000999';
      const routes = (id: string) => [
        (b: ReturnType<typeof agent>) => b.get('/api/admin/deliveries'),
        (b: ReturnType<typeof agent>) => b.get(`/api/admin/deliveries/${id}`),
        (b: ReturnType<typeof agent>) => b.post(`/api/admin/deliveries/${id}/actions`).send(book),
      ];

      for (const call of routes(delivery.id)) expect((await call(agent(app))).status).toBe(401);
      for (const email of [consumer.user.email, market.vendor.user.email, organizer.user.email]) {
        const browser = await signInAs(app, email);
        for (const call of routes(delivery.id)) expect((await call(browser)).status).toBe(403);
      }
      const browser = await staff();
      expect((await browser.get(`/api/admin/deliveries/${unknown}`)).status).toBe(404);
      expect((await act(browser, unknown, book)).status).toBe(404);
      expect((await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe('needs_staff');
    });

    it("shows another consumer's or another vendor's order as Not found", async () => {
      const { order } = await paidOrder();
      const other = await createConsumer(prisma);
      const otherMarket = await createLiveMarket(prisma);

      expect((await (await signInAs(app, other.user.email)).get(`/api/orders/${order.id}`)).status).toBe(404);
      expect((await (await signInAs(app, otherMarket.vendor.user.email)).get(`/api/vendor/orders/${order.id}`)).status).toBe(404);
    });
  });

  describe('the rules the database and the status functions keep', () => {
    it('refuses a second active delivery for one order', async () => {
      const { order } = await paidOrder();

      await expect(prisma.delivery.create({ data: { orderId: order.id, provider: 'staff_maxim', status: 'needs_staff' } })).rejects.toThrow(/deliveries_one_active_per_order_key|Unique constraint/);
    });

    it('closes an order as failed only once its delivery has ended, and only with a reason', async () => {
      const { order } = await paidOrder();
      const outbox = app.get(OutboxService);

      await expect(prisma.$transaction((tx) => changeOrderStatus(tx, { outbox }, { orderId: order.id, from: 'paid', action: 'fail', actorUserId: admin.id, reason: 'x' }))).rejects.toThrow('Cancel or finish the delivery first');
      await expect(prisma.order.update({ where: { id: order.id }, data: { status: 'failed' } })).rejects.toThrow(/orders_fail_check/);
    });
  });
});
