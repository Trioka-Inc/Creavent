import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import { deliveryFeeConfig } from '../../src/config.js';
import { bookDelivery, refreshDeliveries as refresh } from '../../src/deliveries/delivery-jobs.js';
import { deliveryProviders, testCourier, type DeliveryProvider, type DeliveryProviderName } from '../../src/deliveries/provider.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { BOOK_DELIVERY_QUEUE, BossService } from '../../src/notifications/boss.service.js';
import { OutboxService } from '../../src/notifications/outbox.service.js';
import { PublicRefreshService } from '../../src/public/public-refresh.service.js';
import { createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createUser } from './factories.js';
import { FakeDeliveryProvider } from './fake-delivery-provider.js';
import { FakeMaya } from './fake-maya.js';
import { createConsumer, createLiveMarket, createOrder, type LiveMarket } from './orders.js';

const MINUTE = 60_000;

// B8, automatic booking with the test courier (docs/event-shop/03-payments-and-delivery.md §3.3 to §3.8; 01 §3.2,
// §3.4, §5.7, §5.10, §6). A paid order books itself and reaches delivered with nobody at Creavent touching it; staff
// take only what needs a person.
describe('automatic delivery booking (test_courier)', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let maya: FakeMaya;
  let market: LiveMarket;
  let consumer: Awaited<ReturnType<typeof createConsumer>>;
  let admin: Awaited<ReturnType<typeof createUser>>;
  let clock: number;
  let fake: FakeDeliveryProvider;
  let providers: Record<DeliveryProviderName, DeliveryProvider>;
  const saved = { cutoff: process.env.ORDER_CUTOFF_MINUTES, provider: process.env.DELIVERY_PROVIDER };

  beforeAll(() => {
    prisma = createTestPrisma();
    process.env.ORDER_CUTOFF_MINUTES = '0';
    // The default: unset means the test courier.
    delete process.env.DELIVERY_PROVIDER;
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    maya = new FakeMaya();
    clock = Date.now();
    fake = new FakeDeliveryProvider();
    const fees = deliveryFeeConfig();
    const registry = deliveryProviders({ feeConfig: fees.available ? fees.config : null, grabexpress: { clientId: '', clientSecret: '' } });
    providers = { ...registry, test_courier: testCourier(fees.available ? fees.config : null, { stepSeconds: 60, now: () => clock }) };
    app = await createTestApp(undefined, { maya }, providers);
    vi.spyOn(app.get(PublicRefreshService), 'refresh').mockResolvedValue();
    market = await createLiveMarket(prisma);
    consumer = await createConsumer(prisma);
    admin = await createUser(prisma, { isAdmin: true, fullName: 'Glenn Staff' });
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    process.env.ORDER_CUTOFF_MINUTES = saved.cutoff;
    if (saved.provider !== undefined) process.env.DELIVERY_PROVIDER = saved.provider;
    await prisma.$disconnect();
  });

  const emails = (type: string) => prisma.emailNotification.findMany({ where: { type: type as never }, orderBy: { toEmail: 'asc' } });
  const deps = (courier: DeliveryProvider = providers.test_courier) => ({ outbox: app.get(OutboxService), providers: { ...providers, test_courier: courier } });
  const refreshDeliveries = async (jobDeps: ReturnType<typeof deps>) => refresh(prisma, { ...jobDeps, boss: await app.get(BossService).get() });
  const row = (id: string) => prisma.delivery.findUniqueOrThrow({ where: { id } });
  const log = (id: string) => prisma.deliveryEvent.findMany({ where: { deliveryId: id }, orderBy: { createdAt: 'asc' } });
  const later = (ms: number) => {
    clock += ms;
  };

  // An accepted order paid through the API, as in deliveries.int-spec.ts. notes: the address's notes for the rider.
  async function paidOrder(notes: string | null = null) {
    const order = await createOrder(prisma, market, consumer.user.id, { status: 'accepted' });
    if (notes) {
      const shared = await prisma.marketOrder.findUniqueOrThrow({ where: { id: order.marketOrderId } });
      await prisma.marketOrder.update({ where: { id: order.marketOrderId }, data: { dropoffSnapshot: { ...(shared.dropoffSnapshot as object), notes } } });
    }
    const shopper = await signInAs(app, consumer.user.email);
    expect((await shopper.post(`/api/orders/${order.id}/pay`)).status).toBe(200);
    maya.pay(maya.last().id, 'card');
    expect((await shopper.post(`/api/orders/${order.id}/payment/check`)).body.status).toBe('paid');
    const delivery = await prisma.delivery.findFirstOrThrow({ where: { marketOrderId: order.marketOrderId } });
    return { order, delivery, shopper };
  }

  describe('a paid order', () => {
    it('gets a pending test_courier delivery and one book-delivery job keyed to it, and no staff alert', async () => {
      const { delivery, order, shopper } = await paidOrder();

      expect(delivery).toMatchObject({ provider: 'test_courier', status: 'pending', attempts: 0, quoteAmount: expect.anything() });
      // pgboss isn't emptied between test files, so only this delivery's jobs.
      const jobs = await prisma.$queryRaw<{ data: { deliveryId: string }; singleton_key: string }[]>`SELECT data, singleton_key FROM pgboss.job WHERE name = 'book-delivery' AND data->>'deliveryId' = ${delivery.id}`;
      expect(jobs).toEqual([{ data: { deliveryId: delivery.id }, singleton_key: delivery.id }]);
      expect(await emails('staff_alert')).toEqual([]);
      const mine = await shopper.get(`/api/orders/${order.id}`);
      expect(mine.body.delivery.status).toBe('pending');
      expect(JSON.stringify(mine.body)).not.toMatch(/test_courier|externalRef|fareAmount/);
    });
  });

  describe('book-delivery (03 §3.4)', () => {
    it('books with the test courier: a TEST- reference, the fare before rounding, one attempt, logged, nobody alerted', async () => {
      const { delivery } = await paidOrder();

      await bookDelivery(prisma, deps(), delivery.id);

      const booked = await row(delivery.id);
      expect(booked).toMatchObject({ status: 'booked', attempts: 1, lastError: null, bookedAt: expect.any(Date), externalRef: expect.stringMatching(/^TEST-MKT-0001-[0-9A-Z]+$/) });
      // 3.46 road km: 50 + 7 x 1.46 = 60.22, charged as 65.
      expect(booked.fareAmount!.toFixed(2)).toBe('60.22');
      expect((await log(delivery.id)).map((e) => [e.kind, e.fromStatus, e.toStatus])).toEqual([
        ['job', null, 'pending'],
        ['job', 'pending', 'booking'],
        ['job', 'booking', 'booked'],
      ]);
      expect(await emails('staff_alert')).toEqual([]);
    });

    it('claims once: two runs at the same time make one booking call', async () => {
      const { delivery } = await paidOrder();
      fake.bookDelayMs = 300;

      await Promise.all([bookDelivery(prisma, deps(fake), delivery.id), bookDelivery(prisma, deps(fake), delivery.id)]);

      expect(fake.booked()).toBe(1);
      expect(await row(delivery.id)).toMatchObject({ status: 'booked', attempts: 1, externalRef: 'FAKE-MKT-0001-1' });
    });

    it('tries again after the courier confirms nothing was booked, then books', async () => {
      const { delivery } = await paidOrder();
      fake.bookAnswers = [{ outcome: 'retry', error: 'No courier answered' }];

      await expect(bookDelivery(prisma, deps(fake), delivery.id)).rejects.toThrow('trying again');
      expect(await row(delivery.id)).toMatchObject({ status: 'pending', attempts: 1, lastError: 'No courier answered' });
      await bookDelivery(prisma, deps(fake), delivery.id);

      expect(await row(delivery.id)).toMatchObject({ status: 'booked', attempts: 2, lastError: null, externalRef: 'FAKE-MKT-0001-2' });
      expect(fake.booked()).toBe(2);
    });

    it('hands it to staff after three tries, with one alert, and never books a fourth time', async () => {
      const { delivery, order } = await paidOrder();
      fake.bookAnswers = [1, 2, 3, 4].map(() => ({ outcome: 'retry' as const, error: 'No courier answered' }));

      await expect(bookDelivery(prisma, deps(fake), delivery.id)).rejects.toThrow();
      await expect(bookDelivery(prisma, deps(fake), delivery.id)).rejects.toThrow();
      await bookDelivery(prisma, deps(fake), delivery.id);
      await bookDelivery(prisma, deps(fake), delivery.id);

      expect(fake.booked()).toBe(3);
      expect(await row(delivery.id)).toMatchObject({ status: 'needs_staff', attempts: 3, lastError: 'No courier answered (after 3 tries)' });
      const [alert, ...more] = await emails('staff_alert');
      expect(more).toEqual([]);
      expect(alert).toMatchObject({ toEmail: admin.email, relatedEntityId: order.marketOrderId, payload: { reason: 'needs_staff', orderNumbers: ['MKT-0001'], url: `http://localhost:3100/admin/deliveries/${delivery.id}` } });
      expect((alert!.payload as { detail: string }).detail).toContain('No courier answered (after 3 tries)');
    });

    it('hands an interrupted booking to staff without calling the courier again', async () => {
      const { delivery } = await paidOrder();
      await prisma.delivery.update({ where: { id: delivery.id }, data: { status: 'booking', attempts: 1 } });

      await bookDelivery(prisma, deps(fake), delivery.id);

      expect(fake.booked()).toBe(0);
      expect(await row(delivery.id)).toMatchObject({ status: 'needs_staff', lastError: 'Booking was interrupted. Check the provider before booking again.' });
      expect((await emails('staff_alert')).map((e) => (e.payload as { reason: string }).reason)).toEqual(['needs_staff']);
    });

    it("cancels a booking that comes back after the delivery went to staff, so no second rider comes", async () => {
      const { delivery } = await paidOrder();
      fake.bookDelayMs = 400;

      const run = bookDelivery(prisma, deps(fake), delivery.id);
      await new Promise((resolve) => setTimeout(resolve, 200));
      await prisma.delivery.update({ where: { id: delivery.id }, data: { status: 'needs_staff', lastError: 'Booking was interrupted. Check the provider before booking again.' } });
      await run;

      expect(await row(delivery.id)).toMatchObject({ status: 'needs_staff', externalRef: null });
      expect(fake.calls.filter((c) => c.method === 'cancel')).toEqual([{ method: 'cancel', arg: 'FAKE-MKT-0001-1' }]);
      expect((await log(delivery.id)).at(-1)).toMatchObject({ kind: 'job', toStatus: null, note: "Canceled FAKE-MKT-0001-1: the courier booked it after it went to staff" });
    });

    it('hands an unclear answer (the call threw) to staff, never back to pending', async () => {
      const { delivery } = await paidOrder();
      fake.bookAnswers = [new Error('socket hang up')];

      await bookDelivery(prisma, deps(fake), delivery.id);

      expect(await row(delivery.id)).toMatchObject({ status: 'needs_staff', lastError: "The courier's answer was unclear: socket hang up" });
    });

    it('sends it to staff when the address notes say "no rider" (the fallback demo), while the shopper still sees booking', async () => {
      const { delivery, order, shopper } = await paidOrder('Test: no rider');

      await bookDelivery(prisma, deps(), delivery.id);

      expect(await row(delivery.id)).toMatchObject({ status: 'needs_staff', externalRef: null, lastError: 'The test courier found no rider.' });
      expect((await emails('staff_alert')).map((e) => (e.payload as { reason: string }).reason)).toEqual(['needs_staff']);
      const mine = await shopper.get(`/api/orders/${order.id}`);
      expect(mine.body).toMatchObject({ status: 'paid', delivery: { status: 'needs_staff', riderAssignedAt: null } });
    });
  });

  describe('refresh-deliveries (03 §3.4)', () => {
    it('follows the test courier a step a minute, emails the rider and pickup, and completes the order when delivered', async () => {
      const { delivery, order, shopper } = await paidOrder();
      await bookDelivery(prisma, deps(), delivery.id);
      const refresh = () => refreshDeliveries(deps());

      later(30_000);
      await refresh();
      expect((await row(delivery.id)).status).toBe('booked');
      later(30_000);
      await refresh();
      expect(await row(delivery.id)).toMatchObject({ status: 'rider_assigned', riderName: 'Test Rider', riderPhone: '+639000000009', vehiclePlate: 'TEST 001', riderAssignedAt: expect.any(Date) });
      expect((await emails('delivery_rider_assigned')).map((e) => (e.payload as { audience: string }).audience).sort()).toEqual(['consumer', 'vendor']);
      const events = (await log(delivery.id)).length;
      await refresh();
      expect((await log(delivery.id)).length).toBe(events);

      later(MINUTE);
      await refresh();
      expect((await row(delivery.id)).status).toBe('picked_up');
      expect((await emails('delivery_picked_up')).map((e) => e.toEmail)).toEqual([consumer.user.email]);
      later(MINUTE);
      await refresh();

      expect(await row(delivery.id)).toMatchObject({ status: 'delivered', deliveredAt: expect.any(Date) });
      expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ status: 'completed', completedAt: expect.any(Date) });
      expect((await emails('order_completed')).map((e) => (e.payload as { audience: string }).audience).sort()).toEqual(['consumer', 'vendor']);
      expect((await shopper.get(`/api/orders/${order.id}`)).body).toMatchObject({ status: 'completed', delivery: { status: 'delivered' } });
      // Nobody at Creavent touched it.
      expect(await emails('staff_alert')).toEqual([]);
      expect(await prisma.deliveryEvent.count({ where: { deliveryId: delivery.id, actorUserId: { not: null } } })).toBe(0);
    });

    it('walks every step when the courier is ahead, and ignores a late or equal update', async () => {
      const ahead = await paidOrder();
      await bookDelivery(prisma, deps(fake), ahead.delivery.id);
      fake.refreshAnswers = [{ status: 'delivered', riderName: 'Rey D.', riderPhone: '+639000000008', vehiclePlate: 'TEST 002', raw: {} }];

      await refreshDeliveries(deps(fake));

      expect((await log(ahead.delivery.id)).slice(3).map((e) => [e.fromStatus, e.toStatus])).toEqual([
        ['booked', 'rider_assigned'],
        ['rider_assigned', 'picked_up'],
        ['picked_up', 'delivered'],
      ]);
      expect(await row(ahead.delivery.id)).toMatchObject({ status: 'delivered', riderName: 'Rey D.', riderAssignedAt: expect.any(Date), pickedUpAt: expect.any(Date) });
      expect((await prisma.order.findUniqueOrThrow({ where: { id: ahead.order.id } })).status).toBe('completed');

      const behind = await paidOrder();
      await bookDelivery(prisma, deps(fake), behind.delivery.id);
      fake.refreshAnswers = [{ status: 'rider_assigned', riderName: 'Rey D.', riderPhone: '+639000000008', raw: {} }, { status: 'booked', raw: {} }, { status: 'rider_assigned', riderName: 'Someone else', raw: {} }];
      await refreshDeliveries(deps(fake));
      const events = (await log(behind.delivery.id)).length;

      await refreshDeliveries(deps(fake));
      await refreshDeliveries(deps(fake));

      expect(await row(behind.delivery.id)).toMatchObject({ status: 'rider_assigned', riderName: 'Rey D.' });
      expect((await log(behind.delivery.id)).length).toBe(events);
    });

    it('hands a delivery to staff when the courier reports a problem, a failure or a cancel', async () => {
      const problem = await paidOrder();
      await bookDelivery(prisma, deps(fake), problem.delivery.id);
      fake.refreshAnswers = [{ status: 'needs_staff', error: 'The rider canceled', providerStatus: 'CANCELLED', raw: {} }];
      await refreshDeliveries(deps(fake));
      const failed = await paidOrder();
      await bookDelivery(prisma, deps(fake), failed.delivery.id);
      fake.refreshAnswers = [{ status: 'failed', providerStatus: 'FAILED', raw: {} }];

      await refreshDeliveries(deps(fake));

      expect(await row(problem.delivery.id)).toMatchObject({ status: 'needs_staff', lastError: 'The rider canceled', externalRef: 'FAKE-MKT-0001-1' });
      expect(await row(failed.delivery.id)).toMatchObject({ status: 'needs_staff', lastError: 'The courier reported FAILED' });
      expect((await emails('staff_alert')).map((e) => (e.payload as { reason: string }).reason)).toEqual(['needs_staff', 'needs_staff']);
    });

    it('hands a delivery whose booking job is gone (10 minutes in pending or booking) to staff; one whose job still waits, or a staff_maxim one, stays', async () => {
      const stuck = await paidOrder();
      const recent = await paidOrder();
      const waiting = await paidOrder();
      await prisma.$executeRaw`UPDATE deliveries SET updated_at = now() - interval '11 minutes' WHERE id IN (${stuck.delivery.id}::uuid, ${waiting.delivery.id}::uuid)`;
      // The stuck one's job ran out of retries; the waiting one's is still queued (the worker was down).
      const boss = await app.get(BossService).get();
      for (const job of await boss.findJobs(BOOK_DELIVERY_QUEUE, { key: stuck.delivery.id })) await boss.deleteJob(BOOK_DELIVERY_QUEUE, job.id);
      process.env.DELIVERY_PROVIDER = 'staff_maxim';
      const manual = await paidOrder();
      delete process.env.DELIVERY_PROVIDER;
      await prisma.$executeRaw`UPDATE deliveries SET status = 'booked', external_ref = 'MX-1', updated_at = now() - interval '20 minutes' WHERE id = ${manual.delivery.id}::uuid`;

      await refreshDeliveries(deps(fake));

      expect(await row(stuck.delivery.id)).toMatchObject({ status: 'needs_staff', lastError: 'No booking answer for 10 minutes. Check the provider before booking again.' });
      expect((await row(recent.delivery.id)).status).toBe('pending');
      expect((await row(waiting.delivery.id)).status).toBe('pending');
      expect((await row(manual.delivery.id)).status).toBe('booked');
      expect(fake.calls).toEqual([]);
    });
  });

  describe('staff: book it by hand instead (03 §3.6)', () => {
    const act = async (deliveryId: string, body: Record<string, unknown>) => (await signInAs(app, admin.email)).post(`/api/admin/deliveries/${deliveryId}/actions`).send(body);

    it('ends the courier delivery canceled and opens a staff_maxim one in Needs staff, with no new alert, where the console steps apply', async () => {
      const { delivery, order, shopper } = await paidOrder('no rider');
      await bookDelivery(prisma, deps(), delivery.id);

      const res = await act(delivery.id, { action: 'rebook', from: 'needs_staff' });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ provider: 'staff_maxim', status: 'needs_staff', lastError: null, order: { id: order.marketOrderId } });
      expect(res.body.id).not.toBe(delivery.id);
      expect(await row(delivery.id)).toMatchObject({ status: 'canceled', canceledAt: expect.any(Date) });
      expect((await log(res.body.id)).map((e) => [e.kind, e.fromStatus, e.toStatus, e.actorUserId])).toEqual([
        ['staff_action', null, 'pending', admin.id],
        ['staff_action', 'pending', 'needs_staff', admin.id],
      ]);
      expect((await prisma.auditLog.findMany({ where: { actorUserId: admin.id }, orderBy: { action: 'asc' } })).map((a) => a.action)).toEqual(['delivery.cancel', 'delivery.hand_to_staff']);
      // The one alert is the courier's handoff; staff took the new one themselves.
      expect(await emails('staff_alert')).toHaveLength(1);
      const booked = await act(res.body.id, { action: 'book', from: 'needs_staff', externalRef: 'MX-48213', fareAmount: 82.5 });
      expect(booked.body).toMatchObject({ status: 'booked', externalRef: 'MX-48213' });
      expect((await shopper.get(`/api/orders/${order.id}`)).body).toMatchObject({ status: 'paid', delivery: { status: 'booked' } });
    });

    it("cancels the courier's booking first, and refuses with the courier's reason when it can't", async () => {
      await app.close();
      app = await createTestApp(undefined, { maya }, { ...providers, test_courier: fake });
      const { delivery } = await paidOrder();
      await bookDelivery(prisma, deps(fake), delivery.id);
      fake.refreshAnswers = [{ status: 'needs_staff', error: 'The rider canceled', raw: {} }];
      await refreshDeliveries(deps(fake));
      fake.cancelAnswer = { canceled: false, reason: 'Already picked up' };

      const refused = await act(delivery.id, { action: 'rebook', from: 'needs_staff' });

      expect(refused).toMatchObject({ status: 409, body: { message: 'The courier refused to cancel: Already picked up' } });
      expect(await prisma.delivery.count()).toBe(1);
      expect((await row(delivery.id)).status).toBe('needs_staff');
      fake.cancelAnswer = { canceled: true };
      expect((await act(delivery.id, { action: 'rebook', from: 'needs_staff' })).status).toBe(200);
      expect(fake.calls.filter((c) => c.method === 'cancel')).toEqual([
        { method: 'cancel', arg: 'FAKE-MKT-0001-1' },
        { method: 'cancel', arg: 'FAKE-MKT-0001-1' },
      ]);
    });

    it('refuses to book it by hand once the rider has the order: it can only be closed as failed', async () => {
      const { delivery } = await paidOrder();
      await bookDelivery(prisma, deps(fake), delivery.id);
      fake.refreshAnswers = [{ status: 'picked_up', riderName: 'Rey D.', riderPhone: '+639000000008', raw: {} }, { status: 'needs_staff', error: 'The rider stopped answering', raw: {} }];
      await refreshDeliveries(deps(fake));
      await refreshDeliveries(deps(fake));

      const refused = await act(delivery.id, { action: 'rebook', from: 'needs_staff' });

      expect(refused).toMatchObject({ status: 409, body: { message: "The rider already has the order, so it can't be booked again. Close it as failed if it doesn't arrive." } });
      expect(await prisma.delivery.count({ where: { marketOrderId: delivery.marketOrderId } })).toBe(1);
      expect(fake.calls.filter((c) => c.method === 'cancel')).toEqual([]);
    });

    it("refuses staff steps on a delivery the courier is handling, and Book by hand on one that's already by hand; Close as failed works from Needs staff", async () => {
      const handling = await paidOrder();
      await bookDelivery(prisma, deps(), handling.delivery.id);
      for (const body of [
        { action: 'assign_rider', from: 'booked', riderName: 'Juan D.', riderPhone: '0900 000 0009', vehiclePlate: '' },
        { action: 'take_over', from: 'booked', note: 'x' },
        { action: 'fail', from: 'booked', note: 'x' },
        { action: 'rebook', from: 'booked' },
      ]) {
        expect((await act(handling.delivery.id, body)).status, JSON.stringify(body)).toBe(409);
      }
      expect((await row(handling.delivery.id)).status).toBe('booked');

      process.env.DELIVERY_PROVIDER = 'staff_maxim';
      const byHand = await paidOrder();
      delete process.env.DELIVERY_PROVIDER;
      expect(await act(byHand.delivery.id, { action: 'rebook', from: 'needs_staff' })).toMatchObject({ status: 409, body: { message: 'This delivery is already booked by hand' } });

      const noRider = await paidOrder('no rider');
      await bookDelivery(prisma, deps(), noRider.delivery.id);
      const closed = await act(noRider.delivery.id, { action: 'fail', from: 'needs_staff', note: 'No rider found' });
      expect(closed.body).toMatchObject({ status: 'failed', order: { failReason: 'No rider found' } });
    });
  });

  // H4 (00 §1, 01 §5.10): booked without staff.
  it('counts a test courier booking as booked without staff, and not one staff booked by hand after a handoff', async () => {
    const auto = await paidOrder();
    await bookDelivery(prisma, deps(), auto.delivery.id);
    const handoff = await paidOrder('no rider');
    await bookDelivery(prisma, deps(), handoff.delivery.id);
    const browser = await signInAs(app, admin.email);
    const rebooked = await browser.post(`/api/admin/deliveries/${handoff.delivery.id}/actions`).send({ action: 'rebook', from: 'needs_staff' });
    await browser.post(`/api/admin/deliveries/${rebooked.body.id}/actions`).send({ action: 'book', from: 'needs_staff', externalRef: 'MX-1', fareAmount: 70 });

    const res = await browser.get('/api/admin/counts');

    expect(res.body.delivery).toMatchObject({ booked: 2, bookedWithoutStaff: 1, withoutStaffShare: 0.5 });
  });
});
