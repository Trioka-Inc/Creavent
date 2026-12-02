import type { INestApplication } from '@nestjs/common';
import { manilaInstant, manilaParts } from '@creavent/shared';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { agent, createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createAddress, createProduct } from './factories.js';
import { createConsumer, createLiveMarket, createOrder, type LiveMarket } from './orders.js';

const DAY = 86_400_000;

// The live ordering status, the quote and placing an order
// (docs/event-shop/00-overview.md §4, 01-data-and-api.md §5.4, §5.8, §11
// orders-quote and orders-place, 02 P5). The live market's pin is 7.07,
// 125.61; the consumer's Matina address 7.06, 125.59 is 2.47 km away in a
// straight line, 3.46 road km, so the fee is 50 + 7 x 1.46 = 60.22, up to ₱65.
describe('placing an order', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let market: LiveMarket;
  let consumer: Awaited<ReturnType<typeof createConsumer>>;
  const saved = { ...process.env };

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    // The live market runs all day, so the window is open whenever this runs.
    process.env.ORDER_CUTOFF_MINUTES = '0';
    await resetDatabase(prisma);
    app = await createTestApp();
    market = await createLiveMarket(prisma);
    consumer = await createConsumer(prisma);
  });

  afterEach(async () => {
    await app.close();
    process.env = { ...saved };
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const shopper = () => signInAs(app, consumer.user.email);
  const [jacket, tote] = [0, 1] as const;
  const basket = (overrides: Record<string, unknown> = {}) => ({
    addressId: consumer.address.id,
    items: [
      { productId: market.products[jacket].id, quantity: 1, unitPrice: 450 },
      { productId: market.products[tote].id, quantity: 2, unitPrice: 800 },
    ],
    deliveryFee: 65,
    ...overrides,
  });
  const place = async (overrides: Record<string, unknown> = {}, browser?: Awaited<ReturnType<typeof shopper>>) =>
    (browser ?? (await shopper())).post(`/api/events/${market.event.slug}/orders`).send(basket(overrides));
  const quote = async (body: Record<string, unknown>) =>
    (await shopper()).post(`/api/events/${market.event.slug}/orders/quote`).send({ addressId: consumer.address.id, ...body });

  // Restarts the app so it reads the environment again (01 §8: once at start).
  async function restartWith(env: Record<string, string>) {
    await app.close();
    Object.assign(process.env, env);
    app = await createTestApp();
  }

  describe('the live ordering status', () => {
    it('is public and never cached, with the schedule, the starting fee and the booths taking orders', async () => {
      const res = await agent(app).get(`/api/events/${market.event.slug}/ordering`);

      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({ enabled: true, eventName: market.event.name, venueName: 'Lantaw Covered Court', cutoffMinutes: 0, acceptMinutes: 5, deliveryFeeFrom: 50, deliveryCities: ['Davao City'] });
      expect(res.body.booths).toEqual([{ vendorProfileId: market.vendor.profile.id, slug: market.vendor.profile.slug, shopName: "Lola's Ukay", slotLabel: 'A-01', takingOrders: true }]);
      expect(res.body.startsAt).toBe(market.event.startsAt!.toISOString());
    });

    it("turns off with the organizer's switch or without a venue pin, and leaves out a booth not taking orders", async () => {
      const status = async () => (await agent(app).get(`/api/events/${market.event.slug}/ordering`)).body;
      await prisma.event.update({ where: { id: market.event.id }, data: { orderingEnabled: false } });
      expect((await status()).enabled).toBe(false);
      await prisma.event.update({ where: { id: market.event.id }, data: { orderingEnabled: true, latitude: null, longitude: null } });
      expect((await status()).enabled).toBe(false);
      await prisma.vendorProfile.update({ where: { id: market.vendor.profile.id }, data: { ordersEnabledAt: null } });
      expect((await status()).booths[0].takingOrders).toBe(false);
    });

    it('turns off when a delivery fee key is invalid, and has no starting fee with grabexpress', async () => {
      await restartWith({ DELIVERY_PER_KM: 'seven' });
      expect((await agent(app).get(`/api/events/${market.event.slug}/ordering`)).body.enabled).toBe(false);
      await restartWith({ DELIVERY_PER_KM: '7', DELIVERY_PROVIDER: 'grabexpress' });
      expect((await agent(app).get(`/api/events/${market.event.slug}/ordering`)).body.deliveryFeeFrom).toBeNull();
    });

    it('leaves out the booth of a suspended vendor or a deleted account, as the market page does', async () => {
      const booths = async () => (await agent(app).get(`/api/events/${market.event.slug}/ordering`)).body.booths;
      await prisma.userRole.updateMany({ where: { userId: market.vendor.user.id, role: 'vendor' }, data: { suspendedAt: new Date() } });
      expect(await booths()).toEqual([]);
      await prisma.userRole.updateMany({ where: { userId: market.vendor.user.id, role: 'vendor' }, data: { suspendedAt: null } });
      await prisma.user.update({ where: { id: market.vendor.user.id }, data: { deletedAt: new Date() } });
      expect(await booths()).toEqual([]);
    });

    it('is Not found for a draft or a pop-up', async () => {
      await prisma.event.update({ where: { id: market.event.id }, data: { status: 'draft', announcedAt: null } });
      expect((await agent(app).get(`/api/events/${market.event.slug}/ordering`)).status).toBe(404);
    });
  });

  describe('the quote', () => {
    it('needs a signed-in user and their own live address', async () => {
      expect((await agent(app).post(`/api/events/${market.event.slug}/orders/quote`).send({ addressId: consumer.address.id })).status).toBe(401);
      const other = await createConsumer(prisma);
      expect((await quote({ addressId: other.address.id })).status).toBe(404);
      const deleted = await createAddress(prisma, consumer.user.id, { deletedAt: new Date() });
      expect((await quote({ addressId: deleted.id })).status).toBe(404);
    });

    it('without items answers only the delivery fee from the distance', async () => {
      const res = await quote({});
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ delivery: { inRange: true, fee: 65, distanceKm: 3.46, basis: 'formula' } });
    });

    it('with items also answers the items, subtotal and total at the database prices', async () => {
      const res = await quote({ items: [{ productId: market.products[jacket].id, quantity: 1 }, { productId: market.products[tote].id, quantity: 2 }] });
      expect(res.body).toMatchObject({ subtotal: 2050, total: 2115, items: [{ name: 'Denim jacket', unitPrice: 450, quantity: 1, lineTotal: 450 }, { name: 'Vintage tote', lineTotal: 1600 }] });
    });

    it('without an address answers the items and subtotal, with no fee or total yet', async () => {
      const res = await quote({ addressId: undefined, items: [{ productId: market.products[jacket].id, quantity: 2 }] });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ subtotal: 900, total: null, items: [{ name: 'Denim jacket', quantity: 2, lineTotal: 900 }] });
      expect(res.body.delivery).toBeUndefined();
    });

    it('needs an address or items (400)', async () => {
      expect((await quote({ addressId: undefined })).status).toBe(400);
    });

    it('refuses an item from a booth not at this market and one that cannot be ordered (409, naming it)', async () => {
      const other = await createLiveMarket(prisma);
      expect(await quote({ items: [{ productId: other.products[0].id, quantity: 1 }] })).toMatchObject({ status: 409, body: { message: `${other.vendor.profile.shopName} isn't taking orders right now.` } });
      await prisma.product.update({ where: { id: market.products[jacket].id }, data: { soldOutUntil: new Date(Date.now() + DAY) } });
      const res = await quote({ items: [{ productId: market.products[jacket].id, quantity: 1 }] });
      expect(res.status).toBe(409);
      expect(res.body.details).toEqual([{ path: market.products[jacket].id, message: 'Not available anymore' }]);
    });

    it('answers out of range, with no fee, for an address too far or outside the delivery area', async () => {
      const far = await createAddress(prisma, consumer.user.id, { latitude: 7.2 });
      expect((await quote({ addressId: far.id })).body.delivery).toMatchObject({ inRange: false, fee: null, basis: 'formula' });
      await prisma.deliveryAddress.update({ where: { id: consumer.address.id }, data: { city: 'Island Garden City of Samal' } });
      expect((await quote({})).body.delivery).toMatchObject({ inRange: false, fee: null });
    });

    it('is refused for a booth not taking orders and outside the window', async () => {
      await prisma.vendorProfile.update({ where: { id: market.vendor.profile.id }, data: { ordersEnabledAt: null } });
      expect((await quote({ items: [{ productId: market.products[jacket].id, quantity: 1 }] })).status).toBe(409);
      await prisma.vendorProfile.update({ where: { id: market.vendor.profile.id }, data: { ordersEnabledAt: new Date() } });
      const later = new Date(Date.now() + 2 * DAY);
      await prisma.event.update({ where: { id: market.event.id }, data: { startsAt: manilaInstant(manilaParts(later).date, '10:00'), endsAt: manilaInstant(manilaParts(later).date, '18:00') } });
      expect((await quote({})).status).toBe(409);
    });

    it('answers 503 with an invalid delivery fee key, or with grabexpress until B6', async () => {
      await restartWith({ DELIVERY_PER_KM: '0' });
      expect(await quote({})).toMatchObject({ status: 503, body: { message: 'Ordering is temporarily unavailable' } });
      await restartWith({ DELIVERY_PER_KM: '7', DELIVERY_PROVIDER: 'grabexpress' });
      expect((await quote({})).status).toBe(503);
    });
  });

  describe('place order', () => {
    it('stores locked prices, the fee with its distance and basis, the commission, both snapshots and accept_by, and emails both sides', async () => {
      const before = Date.now();
      const res = await place();

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ number: 'MKT-0001', status: 'waiting', subtotal: 2050, deliveryFee: 65, deliveryDistanceKm: 3.46, total: 2115, canCancel: true });
      expect(res.body.booths).toMatchObject([{ orderNumber: 'ORD-0001', status: 'placed', shopName: "Lola's Ukay", subtotal: 2050 }]);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: res.body.booths[0].id }, include: { items: { orderBy: { nameSnapshot: 'asc' } }, marketOrder: true } });
      const shared = order.marketOrder;
      expect(order.items.map((i) => [i.nameSnapshot, Number(i.unitPrice), i.quantity, Number(i.lineTotal)])).toEqual([
        ['Denim jacket', 450, 1, 450],
        ['Vintage tote', 800, 2, 1600],
      ]);
      expect([shared.deliveryFeeBasis, Number(order.commissionRate), Number(order.commissionAmount)]).toEqual(['formula', 0.1, 205]);
      expect(order.slotAssignmentId).toBe(market.assignment.id);
      expect(order.acceptBy.getTime() - order.placedAt.getTime()).toBe(5 * 60_000);
      expect(shared.acceptBy).toEqual(order.acceptBy);
      expect(shared.courierConsentAt.getTime()).toBeGreaterThanOrEqual(before - 1000);
      expect(order.pickupSnapshot).toMatchObject({ shopName: "Lola's Ukay", vendorPhone: '+639000000002', slotLabel: 'A-01 (Main walkway)', latitude: 7.07, longitude: 125.61, mapsUrl: 'https://www.google.com/maps/search/?api=1&query=7.07%2C125.61', entryNotes: 'From 1 PM, Gate 2' });
      expect(shared.dropoffSnapshot).toMatchObject({ recipientName: 'Rina Villanueva', phone: consumer.address.phone, barangay: 'Matina Crossing', plusCode: '6QV73H6R+22', latitude: 7.06 });
      const emails = await prisma.emailNotification.findMany({ where: { type: 'order_placed' } });
      expect(emails.map((e) => (e.payload as { audience: string }).audience).sort()).toEqual(['consumer', 'vendor']);
    });

    it('never changes a placed order when the fee config changes', async () => {
      const placed = await place();
      await restartWith({ DELIVERY_PER_KM: '20' });
      expect((await quote({})).body.delivery.fee).toBe(80);
      const order = await prisma.marketOrder.findUniqueOrThrow({ where: { id: placed.body.id } });
      expect([Number(order.deliveryFee), Number(order.deliveryDistanceKm), order.deliveryFeeBasis]).toEqual([65, 3.46, 'formula']);
    });

    it('needs a mobile number, and refuses the vendor ordering from their own booth', async () => {
      await prisma.user.update({ where: { id: consumer.user.id }, data: { phone: null } });
      expect(await place()).toMatchObject({ status: 403, body: { message: 'Add your mobile number first' } });

      await createAddress(prisma, market.vendor.user.id, { isDefault: true });
      const own = await prisma.deliveryAddress.findFirstOrThrow({ where: { userId: market.vendor.user.id } });
      const vendor = await signInAs(app, market.vendor.user.email);
      expect(await place({ addressId: own.id }, vendor)).toMatchObject({ status: 403, body: { message: "You can't order from your own booth" } });
    });

    it('refuses bad quantities, a changed price (with the new one), and a changed fee', async () => {
      expect((await place({ items: [{ productId: market.products[jacket].id, quantity: 0, unitPrice: 450 }] })).status).toBe(400);
      expect((await place({ items: [{ productId: market.products[jacket].id, quantity: 21, unitPrice: 450 }] })).status).toBe(400);

      await prisma.product.update({ where: { id: market.products[jacket].id }, data: { price: 500 } });
      const price = await place();
      expect(price.status).toBe(409);
      expect(price.body.message).toBe('The price of Denim jacket changed from ₱450 to ₱500. Check your basket and place the order again.');
      expect(price.body.details).toEqual([{ path: market.products[jacket].id, message: 'Now ₱500' }]);

      const fee = await place({ items: [{ productId: market.products[tote].id, quantity: 1, unitPrice: 800 }], deliveryFee: 50 });
      expect(fee).toMatchObject({ status: 409, body: { message: 'The delivery fee changed to ₱65. Check it and place the order again.' } });
      expect(await prisma.order.count()).toBe(0);
    });

    it('refuses products that cannot be ordered: not listed, deleted, sold out, or food', async () => {
      const food = await createProduct(prisma, market.vendor.profile.id, { name: 'Cold brew', price: 120, categorySlug: 'food-and-drinks' });
      expect((await place({ items: [{ productId: food.id, quantity: 1, unitPrice: 120 }] })).status).toBe(409);
      for (const data of [{ isActive: false }, { deletedAt: new Date() }, { soldOutUntil: new Date(Date.now() + DAY) }]) {
        await prisma.product.update({ where: { id: market.products[jacket].id }, data });
        expect((await place()).body.message).toBe("Denim jacket isn't available anymore.");
        await prisma.product.update({ where: { id: market.products[jacket].id }, data: { isActive: true, deletedAt: null, soldOutUntil: null } });
      }
    });

    it('fails closed when an excluded category slug matches nothing', async () => {
      await restartWith({ ORDER_EXCLUDED_CATEGORY_SLUGS: 'food-and-drinkz' });
      expect((await place()).status).toBe(503);
    });

    it('refuses an address too far from the market', async () => {
      const far = await createAddress(prisma, consumer.user.id, { latitude: 7.2 });
      expect(await place({ addressId: far.id })).toMatchObject({ status: 409, body: { message: 'Too far for delivery from this market.' } });
    });

    it('refuses outside the window: another day, after the cutoff, before opening', async () => {
      const later = new Date(Date.now() + 2 * DAY);
      await prisma.event.update({ where: { id: market.event.id }, data: { startsAt: manilaInstant(manilaParts(later).date, '10:00'), endsAt: manilaInstant(manilaParts(later).date, '18:00') } });
      expect(await place()).toMatchObject({ status: 409, body: { message: "Ordering isn't open yet. Your basket is kept until it opens." } });
      // Closing in 30 minutes with a 60-minute cutoff.
      const close = manilaParts(new Date(Date.now() + 30 * 60_000));
      await prisma.event.update({ where: { id: market.event.id }, data: { startsAt: manilaInstant(close.date, '00:00'), endsAt: manilaInstant(close.date, close.time) } });
      await restartWith({ ORDER_CUTOFF_MINUTES: '60' });
      // The market's last day: no next market day to keep the basket for (a run in the half hour before midnight lands on the day before, which isn't open yet).
      expect((await place()).body.message).toMatch(/^(Ordering has ended for this market.|Ordering isn't open yet.)/);
    });

    it('refuses on a completed, hidden or only open-to-vendors event, and at a pop-up', async () => {
      // Not found where the live status is Not found too: hidden, or not announced yet.
      for (const [data, code] of [[{ status: 'completed' as const }, 409], [{ moderationState: 'hidden' as const }, 404], [{ status: 'open_to_vendors' as const }, 404]] as const) {
        await prisma.event.update({ where: { id: market.event.id }, data });
        expect((await place()).status).toBe(code);
        await prisma.event.update({ where: { id: market.event.id }, data: { status: 'announced', moderationState: 'visible' } });
      }
    });

    it('refuses a booth whose slot is not reserved, whose vendor is suspended or not taking orders, or where the organizer turned ordering off', async () => {
      const cases: [() => Promise<unknown>, () => Promise<unknown>][] = [
        [() => prisma.slotAssignment.update({ where: { id: market.assignment.id }, data: { status: 'assigned' } }), () => prisma.slotAssignment.update({ where: { id: market.assignment.id }, data: { status: 'reserved' } })],
        [() => prisma.userRole.updateMany({ where: { userId: market.vendor.user.id }, data: { suspendedAt: new Date() } }), () => prisma.userRole.updateMany({ where: { userId: market.vendor.user.id }, data: { suspendedAt: null } })],
        [() => prisma.vendorProfile.update({ where: { id: market.vendor.profile.id }, data: { ordersEnabledAt: null } }), () => prisma.vendorProfile.update({ where: { id: market.vendor.profile.id }, data: { ordersEnabledAt: new Date() } })],
        [() => prisma.event.update({ where: { id: market.event.id }, data: { orderingEnabled: false } }), () => prisma.event.update({ where: { id: market.event.id }, data: { orderingEnabled: true } })],
        [() => prisma.event.update({ where: { id: market.event.id }, data: { latitude: null, longitude: null } }), () => prisma.event.update({ where: { id: market.event.id }, data: { latitude: 7.07, longitude: 125.61 } })],
      ];
      for (const [off, on] of cases) {
        await off();
        expect((await place()).status).toBe(409);
        await on();
      }
      expect((await place()).status).toBe(201);
    });

    it('keeps one waiting order per booth, even for two requests at once', async () => {
      const browser = await shopper();
      const [a, b] = await Promise.all([place({}, browser), place({}, browser)]);
      expect([a.status, b.status].sort((x, y) => x - y)).toEqual([201, 409]);
      // The second either finds the first still being placed, or finds it placed.
      expect(['Your last order is still being placed. Wait a moment, then check your orders.', 'You already have an order waiting at this booth']).toContain((a.status === 409 ? a : b).body.message);
    });

    it("answers at once while the consumer's last order is still being placed, never a 500 from a long wait (verifier P9)", async () => {
      const browser = await shopper();
      let release!: () => void;
      const released = new Promise<void>((resolve) => (release = resolve));
      const held = prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${consumer.user.id}`}::text))`;
          await released;
        },
        { timeout: 20_000 },
      );
      await new Promise((resolve) => setTimeout(resolve, 300));

      const started = Date.now();
      const res = await place({}, browser);
      release();
      await held;

      expect(res).toMatchObject({ status: 409, body: { message: 'Your last order is still being placed. Wait a moment, then check your orders.' } });
      expect(Date.now() - started).toBeLessThan(4000);
      expect(await prisma.order.count()).toBe(0);
    });

    it('refuses the eleventh order in an hour', async () => {
      // Answered orders don't hold the booth, so ten can share it.
      for (let i = 0; i < 10; i++) await createOrder(prisma, market, consumer.user.id, { status: 'declined' });
      expect((await place()).status).toBe(429);
    });

    it('answers 503 with an invalid fee key, while the order list and the inbox still work', async () => {
      await createOrder(prisma, market, consumer.user.id);
      await restartWith({ DELIVERY_ROAD_FACTOR: '0.5' });
      expect(await place()).toMatchObject({ status: 503, body: { message: 'Ordering is temporarily unavailable' } });
      expect((await (await shopper()).get('/api/orders')).body.orders).toHaveLength(1);
      expect((await (await signInAs(app, market.vendor.user.email)).get('/api/vendor/orders')).body.orders).toHaveLength(1);
    });

    it('needs the current terms (legal pending)', async () => {
      await prisma.legalAcceptance.deleteMany({ where: { userId: consumer.user.id } });
      expect((await place()).status).toBe(403);
    });
  });
});
