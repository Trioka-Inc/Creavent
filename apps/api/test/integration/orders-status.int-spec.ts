import type { INestApplication } from '@nestjs/common';
import { manilaInstant, manilaParts } from '@creavent/shared';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { OutboxService } from '../../src/notifications/outbox.service.js';
import { expireOrders } from '../../src/orders/expire-orders.js';
import { changeOrderStatus } from '../../src/orders/order-status.js';
import { PublicRefreshService } from '../../src/public/public-refresh.service.js';
import { createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { addRole, createUser, createVendor } from './factories.js';
import { createConsumer, createLiveMarket, createOrder, type LiveMarket } from './orders.js';

// changeOrderStatus and the vendor's inbox (docs/event-shop/01-data-and-api.md
// §3.2, §5.5, §6, §11 orders-status; 02 P6, P10).
describe('order status changes', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let market: LiveMarket;
  let consumer: Awaited<ReturnType<typeof createConsumer>>;
  const cutoff = process.env.ORDER_CUTOFF_MINUTES;

  beforeAll(() => {
    prisma = createTestPrisma();
    // The live market runs all day, so the window is open whenever this runs.
    process.env.ORDER_CUTOFF_MINUTES = '0';
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    app = await createTestApp();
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

  const vendorBrowser = () => signInAs(app, market.vendor.user.email);
  const emails = (type: string) => prisma.emailNotification.findMany({ where: { type: type as never }, orderBy: { toEmail: 'asc' } });
  const audits = (action: string) => prisma.auditLog.findMany({ where: { action } });

  describe('the inbox', () => {
    it('is for vendors only, and a suspended vendor can still read it', async () => {
      const shopper = await signInAs(app, consumer.user.email);
      expect((await shopper.get('/api/vendor/orders')).status).toBe(403);
      await prisma.userRole.updateMany({ where: { userId: market.vendor.user.id }, data: { suspendedAt: new Date() } });
      expect((await (await vendorBrowser()).get('/api/vendor/orders')).status).toBe(200);
    });

    it('lists open orders with the server time, and only the first name, phone, barangay and city of the drop-off', async () => {
      await createOrder(prisma, market, consumer.user.id);
      await createOrder(prisma, market, (await createConsumer(prisma)).user.id, { status: 'declined' });
      const res = await (await vendorBrowser()).get('/api/vendor/orders');

      expect(res.status).toBe(200);
      expect(res.body.openCount).toBe(1);
      expect(Date.parse(res.body.serverTime)).toBeGreaterThan(Date.now() - 60_000);
      expect(res.body.orders).toHaveLength(1);
      const [order] = res.body.orders;
      expect(order).toMatchObject({
        number: 'ORD-0001',
        status: 'placed',
        slotLabel: 'A-01',
        subtotal: 1250,
        commissionAmount: 125,
        vendorAmount: 1125,
        recipientFirstName: 'Ana',
        recipientPhone: '+639000000003',
        dropoffBarangay: 'Matina Crossing',
        dropoffCity: 'Davao City',
      });
      expect(order.items.map((i: { name: string; quantity: number }) => `${i.name} x${i.quantity}`)).toEqual(['Denim jacket x1', 'Vintage tote x1']);
      expect(JSON.stringify(res.body)).not.toMatch(/12 Example St|green gate|125\.59|6QV7/);

      const done = await (await vendorBrowser()).get('/api/vendor/orders?view=done');
      expect(done.body.orders.map((o: { status: string }) => o.status)).toEqual(['declined']);
    });

    it('always lists every waiting order, however many accepted orders are open', async () => {
      const past = new Date(Date.now() - 60_000);
      for (let i = 0; i < 50; i++) await createOrder(prisma, market, consumer.user.id, { status: 'accepted', acceptBy: past });
      const fresh = await createOrder(prisma, market, (await createConsumer(prisma)).user.id);
      const res = await (await vendorBrowser()).get('/api/vendor/orders');

      expect(res.body.openCount).toBe(1);
      expect(res.body.orders.map((o: { id: string }) => o.id)).toContain(fresh.id);
    });

    it('says which of the vendor\'s markets take orders now', async () => {
      const vendor = await vendorBrowser();
      expect((await vendor.get('/api/vendor/orders')).body.orderingNow).toEqual([{ eventId: market.event.id, eventName: market.event.name, closesAt: expect.any(String) }]);

      await prisma.event.update({ where: { id: market.event.id }, data: { orderingEnabled: false } });
      expect((await vendor.get('/api/vendor/orders')).body.orderingNow).toEqual([]);
      await prisma.event.update({ where: { id: market.event.id }, data: { orderingEnabled: true } });
      await prisma.slotAssignment.update({ where: { id: market.assignment.id }, data: { status: 'released' } });
      expect((await vendor.get('/api/vendor/orders')).body.orderingNow).toEqual([]);
    });

    it('is empty outside the market hours', async () => {
      const day = 86_400_000;
      await prisma.event.update({ where: { id: market.event.id }, data: { startsAt: manilaInstant(manilaParts(new Date(Date.now() + 2 * day)).date, '10:00'), endsAt: manilaInstant(manilaParts(new Date(Date.now() + 3 * day)).date, '18:00') } });
      expect((await (await vendorBrowser()).get('/api/vendor/orders')).body.orderingNow).toEqual([]);
    });

    it("finds another vendor's order Not found", async () => {
      const order = await createOrder(prisma, market, consumer.user.id);
      const other = await createVendor(prisma);
      const browser = await signInAs(app, other.user.email);
      expect((await browser.get(`/api/vendor/orders/${order.id}`)).status).toBe(404);
      expect((await browser.post(`/api/vendor/orders/${order.id}/accept`)).status).toBe(404);
      expect((await (await vendorBrowser()).get(`/api/vendor/orders/${order.id}`)).body.number).toBe('ORD-0001');
    });
  });

  describe('accept', () => {
    it('accepts, writes the audit row, and opens payment for the consumer (the only booth answered, 05 §5.1)', async () => {
      const order = await createOrder(prisma, market, consumer.user.id);
      const res = await (await vendorBrowser()).post(`/api/vendor/orders/${order.id}/accept`);

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('accepted');
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(row.acceptedAt).not.toBeNull();
      expect(await audits('order.accept')).toMatchObject([{ actorUserId: market.vendor.user.id, entityId: order.id, changes: { status: { from: 'placed', to: 'accepted' } } }]);
      expect(await emails('order_accepted')).toEqual([]);
      expect(await emails('market_order_payable')).toMatchObject([{ toEmail: consumer.user.email, relatedEntityType: 'market_order', relatedEntityId: order.marketOrderId }]);
    });

    it("is refused once time's up, after an answer, and for the consumer", async () => {
      const late = await createOrder(prisma, market, consumer.user.id, { acceptBy: new Date(Date.now() - 1000) });
      const vendor = await vendorBrowser();
      expect(await vendor.post(`/api/vendor/orders/${late.id}/accept`)).toMatchObject({ status: 409, body: { message: "Time's up for this order." } });
      expect((await vendor.post(`/api/vendor/orders/${late.id}/decline`).send({ reason: 'out_of_stock' })).status).toBe(409);

      const answered = await createOrder(prisma, market, (await createConsumer(prisma)).user.id, { status: 'declined' });
      expect(await vendor.post(`/api/vendor/orders/${answered.id}/accept`)).toMatchObject({ status: 409, body: { message: 'This order was already answered' } });

      expect((await (await signInAs(app, consumer.user.email)).post(`/api/vendor/orders/${late.id}/accept`)).status).toBe(403);
    });

    it('says the order was just canceled when the customer canceled it first (02 P6)', async () => {
      const order = await createOrder(prisma, market, consumer.user.id, { status: 'canceled', canceledBy: 'consumer' });
      const vendor = await vendorBrowser();
      expect(await vendor.post(`/api/vendor/orders/${order.id}/accept`)).toMatchObject({ status: 409, body: { message: 'This order was just canceled.' } });
      expect((await vendor.post(`/api/vendor/orders/${order.id}/decline`).send({ reason: 'out_of_stock' })).body.message).toBe('This order was just canceled.');
    });

    it('is refused on a hidden event or an ended slot, and for a suspended vendor', async () => {
      const order = await createOrder(prisma, market, consumer.user.id);
      const vendor = await vendorBrowser();
      await prisma.event.update({ where: { id: market.event.id }, data: { moderationState: 'hidden' } });
      expect((await vendor.post(`/api/vendor/orders/${order.id}/accept`)).status).toBe(409);
      await prisma.event.update({ where: { id: market.event.id }, data: { moderationState: 'visible' } });
      await prisma.slotAssignment.update({ where: { id: market.assignment.id }, data: { status: 'removed' } });
      expect((await vendor.post(`/api/vendor/orders/${order.id}/accept`)).status).toBe(409);
      await prisma.userRole.updateMany({ where: { userId: market.vendor.user.id }, data: { suspendedAt: new Date() } });
      expect((await vendor.post(`/api/vendor/orders/${order.id}/accept`)).status).toBe(403);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('placed');
    });

    it('races the expiry job: exactly one wins', async () => {
      const order = await createOrder(prisma, market, consumer.user.id, { acceptBy: new Date(Date.now() + 1500) });
      const vendor = await vendorBrowser();
      await new Promise((r) => setTimeout(r, 1400));
      const [accept] = await Promise.all([vendor.post(`/api/vendor/orders/${order.id}/accept`), expireOrders(prisma, app.get(OutboxService), new Date(Date.now() + 200))]);
      const row = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
      expect(accept.status === 200).toBe(row.status === 'accepted');
      expect(['accepted', 'expired']).toContain(row.status);
    });
  });

  describe('decline', () => {
    it('stores the reason and the note, audits the code, and tells the consumer no booth could take the order', async () => {
      const order = await createOrder(prisma, market, consumer.user.id);
      const res = await (await vendorBrowser()).post(`/api/vendor/orders/${order.id}/decline`).send({ reason: 'other', note: 'Only the blue one is left. Order it again.' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'declined', declineReason: 'other', declineNote: 'Only the blue one is left. Order it again.' });
      expect(await audits('order.decline')).toMatchObject([{ reason: 'other' }]);
      expect(await emails('order_declined')).toEqual([]);
      expect(await emails('market_order_unfulfilled')).toMatchObject([{ toEmail: consumer.user.email }]);
    });

    it('needs a note for "other"', async () => {
      const order = await createOrder(prisma, market, consumer.user.id);
      expect((await (await vendorBrowser()).post(`/api/vendor/orders/${order.id}/decline`).send({ reason: 'other', note: '' })).status).toBe(400);
    });
  });

  describe('cancel', () => {
    it('lets the consumer cancel a placed or accepted order, emailing the vendor', async () => {
      const placed = await createOrder(prisma, market, consumer.user.id);
      const shopper = await signInAs(app, consumer.user.email);
      const res = await shopper.post(`/api/orders/${placed.id}/cancel`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'canceled', canceledBy: 'consumer', cancelReason: null, canCancel: false });
      expect(await emails('order_canceled')).toMatchObject([{ toEmail: market.vendor.user.email, payload: { audience: 'vendor', canceledBy: 'consumer' } }]);
      expect(await audits('order.cancel')).toMatchObject([{ actorUserId: consumer.user.id }]);

      const accepted = await createOrder(prisma, market, consumer.user.id, { status: 'accepted' });
      expect((await shopper.post(`/api/orders/${accepted.id}/cancel`)).body.status).toBe('canceled');
      expect(await shopper.post(`/api/orders/${accepted.id}/cancel`)).toMatchObject({ status: 409, body: { message: 'This order can no longer be canceled' } });
    });

    it('cancels an order the vendor accepted meanwhile, since an accepted order can be canceled too', async () => {
      const order = await createOrder(prisma, market, consumer.user.id);
      // The consumer's request read it placed; the vendor's accept landed before its update.
      await prisma.order.update({ where: { id: order.id }, data: { status: 'accepted', acceptedAt: new Date() } });
      const outbox = app.get(OutboxService);
      await prisma.$transaction((tx) => changeOrderStatus(tx, { outbox }, { orderId: order.id, from: 'placed', action: 'cancel', actorUserId: consumer.user.id, canceledBy: 'consumer' }));

      expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ status: 'canceled', canceledBy: 'consumer' });
      expect(await audits('order.cancel')).toMatchObject([{ changes: { status: { from: 'accepted', to: 'canceled' } } }]);
    });

    it('lets a cancel sent with an accept win, whichever lands first', async () => {
      const shopper = await signInAs(app, consumer.user.email);
      const vendor = await vendorBrowser();
      for (let i = 0; i < 3; i++) {
        const order = await createOrder(prisma, market, consumer.user.id);
        const [accept, cancel] = await Promise.all([vendor.post(`/api/vendor/orders/${order.id}/accept`), shopper.post(`/api/orders/${order.id}/cancel`)]);
        expect(cancel.status).toBe(200);
        expect([200, 409]).toContain(accept.status);
        expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('canceled');
      }
    });

    it('records a cancel after accept_by as the expiry it is, so it counts as one (H3)', async () => {
      const order = await createOrder(prisma, market, consumer.user.id, { acceptBy: new Date(Date.now() - 1000) });
      const shopper = await signInAs(app, consumer.user.email);
      expect((await shopper.get(`/api/orders/${order.id}`)).body.canCancel).toBe(false);
      const res = await shopper.post(`/api/orders/${order.id}/cancel`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'unfulfilled', canCancel: false, booths: [{ status: 'expired' }] });
      expect(await audits('order.cancel')).toEqual([]);
      expect(await emails('order_canceled')).toEqual([]);
      expect((await emails('order_expired')).map((e) => (e.payload as { audience: string }).audience)).toEqual(['vendor']);
      expect(await emails('market_order_unfulfilled')).toHaveLength(1);
    });

    it("finds another consumer's order Not found", async () => {
      const order = await createOrder(prisma, market, consumer.user.id);
      const other = await signInAs(app, (await createConsumer(prisma)).user.email);
      expect((await other.get(`/api/orders/${order.id}`)).status).toBe(404);
      expect((await other.post(`/api/orders/${order.id}/cancel`)).status).toBe(404);
    });

    it('lets the vendor cancel with a reason, emailing the consumer', async () => {
      const order = await createOrder(prisma, market, consumer.user.id, { status: 'accepted' });
      const vendor = await vendorBrowser();
      expect((await vendor.post(`/api/vendor/orders/${order.id}/cancel`).send({ reason: '' })).status).toBe(400);
      const res = await vendor.post(`/api/vendor/orders/${order.id}/cancel`).send({ reason: 'Accepted by mistake' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ status: 'canceled', canceledBy: 'vendor', cancelReason: 'Accepted by mistake' });
      expect(await emails('order_canceled')).toMatchObject([{ toEmail: consumer.user.email, payload: { audience: 'consumer', canceledBy: 'vendor', reason: 'Accepted by mistake' } }]);
    });

    describe('by the system', () => {
      async function openOrders() {
        const placed = await createOrder(prisma, market, consumer.user.id);
        const accepted = await createOrder(prisma, market, (await createConsumer(prisma)).user.id, { status: 'accepted' });
        const declined = await createOrder(prisma, market, (await createConsumer(prisma)).user.id, { status: 'declined' });
        return [placed, accepted, declined];
      }

      async function expectSystemCancel(reason: string, ids: string[], actorUserId: string) {
        const rows = await prisma.order.findMany({ where: { id: { in: ids } }, orderBy: { number: 'asc' } });
        expect(rows.map((o) => [o.status, o.canceledBy, o.cancelReason])).toEqual([
          ['canceled', 'system', reason],
          ['canceled', 'system', reason],
          ['declined', null, null],
        ]);
        // Both sides of both orders, and an audit row each for the person whose action canceled them.
        expect(await emails('order_canceled')).toHaveLength(4);
        expect(await audits('order.cancel')).toMatchObject([
          { actorUserId, reason },
          { actorUserId, reason },
        ]);
      }

      it('cancels when an admin hides the event', async () => {
        const orders = await openOrders();
        const admin = await createUser(prisma, { isAdmin: true });
        const res = await (await signInAs(app, admin.email)).post(`/api/admin/events/${market.event.id}/hide`).send({ reason: 'Reported as fake' });
        expect(res.status).toBe(200);
        await expectSystemCancel('The event was hidden', orders.map((o) => o.id), admin.id);
      });

      it('cancels when the organizer cancels the event', async () => {
        const orders = await openOrders();
        const res = await (await signInAs(app, market.organizer.user.email)).post(`/api/organizer/events/${market.event.id}/cancel`).send({ reason: null });
        expect(res.status).toBe(201);
        await expectSystemCancel('The event was canceled', orders.map((o) => o.id), market.organizer.user.id);
      });

      it("cancels when the vendor's role is suspended", async () => {
        const orders = await openOrders();
        const admin = await createUser(prisma, { isAdmin: true });
        const res = await (await signInAs(app, admin.email)).post(`/api/admin/users/${market.vendor.user.id}/roles/vendor/suspend`).send({ reason: 'Scam reports' });
        expect(res.status).toBe(200);
        await expectSystemCancel('The vendor is unavailable', orders.map((o) => o.id), admin.id);
      });

      it('cancels when the organizer removes the vendor from the market (04 §5 Q23)', async () => {
        const orders = await openOrders();
        const organizer = await signInAs(app, market.organizer.user.email);
        const res = await organizer.post(`/api/organizer/events/${market.event.id}/applications/${market.assignment.applicationId}/remove`).send({ canReapply: true, note: null });
        expect(res.status).toBe(201);
        await expectSystemCancel('The vendor is unavailable', orders.map((o) => o.id), market.organizer.user.id);
      });
    });
  });

  describe('the expiry job', () => {
    it('expires placed orders at accept_by, emails both sides, and a second run does nothing', async () => {
      const due = await createOrder(prisma, market, consumer.user.id, { acceptBy: new Date(Date.now() - 1000) });
      const notYet = await createOrder(prisma, market, (await createConsumer(prisma)).user.id);
      const outbox = app.get(OutboxService);

      expect(await expireOrders(prisma, outbox)).toBe(1);
      expect((await prisma.order.findUniqueOrThrow({ where: { id: due.id } })).status).toBe('expired');
      expect((await prisma.order.findUniqueOrThrow({ where: { id: notYet.id } })).status).toBe('placed');
      expect((await emails('order_expired')).map((e) => (e.payload as { audience: string }).audience)).toEqual(['vendor']);
      expect(await emails('market_order_unfulfilled')).toMatchObject([{ toEmail: consumer.user.email }]);
      expect(await prisma.auditLog.count()).toBe(0);
      expect(await expireOrders(prisma, outbox)).toBe(0);
    });
  });

  describe('switches', () => {
    it('turns the vendor\'s "Take orders online" on with the Vendor Terms, and off', async () => {
      const vendor = await vendorBrowser();
      expect((await vendor.put('/api/vendor/ordering').send({ enabled: true })).status).toBe(400);
      const on = await vendor.put('/api/vendor/ordering').send({ enabled: true, acceptTerms: true });
      expect(on.status).toBe(200);
      expect(Date.parse(on.body.ordersEnabledAt)).toBeGreaterThan(Date.now() - 60_000);
      expect((await vendor.put('/api/vendor/ordering').send({ enabled: false })).body).toEqual({ ordersEnabledAt: null });
      expect((await prisma.vendorProfile.findUniqueOrThrow({ where: { id: market.vendor.profile.id } })).ordersEnabledAt).toBeNull();

      expect((await (await signInAs(app, consumer.user.email)).put('/api/vendor/ordering').send({ enabled: false })).status).toBe(403);
      await prisma.userRole.updateMany({ where: { userId: market.vendor.user.id }, data: { suspendedAt: new Date() } });
      expect((await vendor.put('/api/vendor/ordering').send({ enabled: true, acceptTerms: true })).status).toBe(403);
    });

    it('turns the organizer\'s "Let shoppers order at this event" off, for their own event only', async () => {
      const organizer = await signInAs(app, market.organizer.user.email);
      const res = await organizer.put(`/api/organizer/events/${market.event.id}/ordering`).send({ enabled: false });
      expect(res.status).toBe(200);
      expect(res.body.ordering).toEqual({ enabled: false });
      expect((await prisma.event.findUniqueOrThrow({ where: { id: market.event.id } })).orderingEnabled).toBe(false);

      const rival = await createVendor(prisma);
      await addRole(prisma, rival.user.id, 'organizer', { approvalStatus: 'approved', onboardingStep: 4 });
      await prisma.organizerProfile.create({ data: { userId: rival.user.id, displayName: 'Rival Markets' } });
      expect((await (await signInAs(app, rival.user.email)).put(`/api/organizer/events/${market.event.id}/ordering`).send({ enabled: true })).status).toBe(404);
    });
  });
});
