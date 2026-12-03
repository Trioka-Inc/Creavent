import type { INestApplication } from '@nestjs/common';
import { manilaParts } from '@creavent/shared';
import type { App } from 'supertest/types.js';
import type { OrderStatus, Prisma, PrismaClient } from '../../src/generated/prisma/client.js';
import { agent, createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { readyEvent } from './events.js';
import { createProduct, createUser, createVendor } from './factories.js';
import { addBooth, createConsumer, createLiveMarket, createOrder, type LiveMarket } from './orders.js';
import { VIEW_CAPS } from '../../src/public/public-market.service.js';

// B7: H1's daily view counter and the admin counts page (docs/event-shop/00-overview.md §1;
// 01-data-and-api.md §2.14, §5.2, §5.10; 04 §2).
describe('counts (B7)', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let market: LiveMarket;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    app = await createTestApp();
    market = await createLiveMarket(prisma);
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('the view counter', () => {
    let ip = 0;
    // Each from its own address unless the test names one, so the per-address limit stays out of the way.
    const view = (slug: string, body: object = {}, from = `192.0.2.${(ip = (ip % 250) + 1)}`) =>
      agent(app).post(`/api/public/events/${slug}/market/views`).set('X-Forwarded-For', from).send(body);

    it("adds each market page visit and product sheet opened to that Manila day's count, and keeps nothing about who", async () => {
      const [jacket, tote] = market.products;

      for (const body of [{}, {}, { productId: jacket.id }, { productId: jacket.id }, { productId: tote.id }]) {
        expect((await view(market.event.slug, body)).status).toBe(204);
      }

      const rows = await prisma.marketViewCount.findMany();
      const today = manilaParts(new Date()).date;
      expect(rows.map((r) => ({ day: r.day.toISOString().slice(0, 10), eventId: r.eventId, productId: r.productId, count: r.count }))).toEqual(
        expect.arrayContaining([
          { day: today, eventId: market.event.id, productId: null, count: 2 },
          { day: today, eventId: market.event.id, productId: jacket.id, count: 2 },
          { day: today, eventId: market.event.id, productId: tote.id, count: 1 },
        ]),
      );
      expect(rows).toHaveLength(3);
      const columns = await prisma.$queryRaw<{ column_name: string }[]>`
        SELECT column_name FROM information_schema.columns WHERE table_name = 'market_view_counts' ORDER BY column_name
      `;
      expect(columns.map((c) => c.column_name)).toEqual(['count', 'day', 'event_id', 'id', 'product_id']);
    });

    it('counts only a live market page and the products listed on it', async () => {
      const stranger = await createVendor(prisma);
      const elsewhere = await createProduct(prisma, stranger.profile.id);
      const removed = await createProduct(prisma, market.vendor.profile.id, { name: 'Old tote', deletedAt: new Date() });

      expect((await view('no-such-market')).status).toBe(404);
      expect((await view(market.event.slug, { productId: elsewhere.id })).status).toBe(404);
      expect((await view(market.event.slug, { productId: removed.id })).status).toBe(404);
      expect((await view(market.event.slug, { productId: 'not-a-uuid' })).status).toBe(400);
      // A suspended vendor's booth leaves the market page (02 P3), and so do its products.
      await prisma.userRole.updateMany({ where: { userId: market.vendor.user.id, role: 'vendor' }, data: { suspendedAt: new Date() } });
      expect((await view(market.event.slug, { productId: market.products[0].id })).status).toBe(404);
      await prisma.event.update({ where: { id: market.event.id }, data: { moderationState: 'hidden' } });
      expect((await view(market.event.slug)).status).toBe(404);
      expect(await prisma.marketViewCount.count()).toBe(0);
    });

    // A crowd on one venue Wi-Fi shares an address, so only bursts are refused (01 §5.2).
    it('takes at most 5 a second from one address, and counts nothing over that', async () => {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) statuses.push((await view(market.event.slug, {}, '198.51.100.7')).status);

      expect(statuses).toEqual([204, 204, 204, 204, 204, 429]);
      expect((await view(market.event.slug, {}, '198.51.100.8')).status).toBe(204);
      expect((await prisma.marketViewCount.findFirstOrThrow()).count).toBe(6);
    });

    // A client can write its own X-Forwarded-For; our proxies append the address they saw on its right.
    it('limits by the address our proxy saw, not entries the client made up', async () => {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) statuses.push((await view(market.event.slug, {}, `203.0.113.${i + 1}, 198.51.100.9`)).status);

      expect(statuses).toEqual([204, 204, 204, 204, 204, 429]);
    });

    // The address limit can be dodged by calling the API directly, so each counter also stops at a daily cap (01 §5.2).
    it('stops each counter at its daily cap, quietly, and starts again the next day', async () => {
      const [jacket, tote] = market.products;
      const today = new Date(`${manilaParts(new Date()).date}T00:00:00Z`);
      const yesterday = new Date(today.getTime() - 86_400_000);
      await prisma.marketViewCount.createMany({
        data: [
          { day: today, eventId: market.event.id, productId: null, count: VIEW_CAPS.visits - 1 },
          { day: today, eventId: market.event.id, productId: jacket.id, count: VIEW_CAPS.productViews },
          { day: yesterday, eventId: market.event.id, productId: tote.id, count: VIEW_CAPS.productViews },
        ],
      });

      for (const body of [{}, {}, { productId: jacket.id }, { productId: tote.id }]) {
        expect((await view(market.event.slug, body)).status).toBe(204);
      }

      const count = async (productId: string | null, day = today) =>
        (await prisma.marketViewCount.findFirstOrThrow({ where: { eventId: market.event.id, productId, day } })).count;
      expect(await count(null)).toBe(VIEW_CAPS.visits);
      expect(await count(jacket.id)).toBe(VIEW_CAPS.productViews);
      expect(await count(tote.id)).toBe(1);
      expect(await count(tote.id, yesterday)).toBe(VIEW_CAPS.productViews);
    });
  });

  describe('the admin counts page', () => {
    let admin: Awaited<ReturnType<typeof createUser>>;
    let consumer: Awaited<ReturnType<typeof createConsumer>>;

    beforeEach(async () => {
      admin = await createUser(prisma, { isAdmin: true });
      consumer = await createConsumer(prisma);
    });

    const counts = async (query = '') => (await signInAs(app, admin.email)).get(`/api/admin/counts${query}`);
    const noFees = { deliveries: 0, averageFee: null, averageFare: null, averageDifference: null };
    const bandLabels = ['Up to 2 km', '2 to 5 km', '5 to 8 km', '8 to 12 km', 'Over 12 km'];

    it('is for admins only: 401 signed out, 403 for a consumer, a vendor and an organizer', async () => {
      expect((await agent(app).get('/api/admin/counts')).status).toBe(401);
      for (const email of [consumer.user.email, market.vendor.user.email, market.organizer.user.email]) {
        expect((await (await signInAs(app, email)).get('/api/admin/counts')).status).toBe(403);
      }
    });

    it('answers with zeros and no shares before anything happened, never dividing by zero', async () => {
      const res = await counts();

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        events: [],
        views: [],
        vendorOrders: [],
        answers: { accepted: 0, declined: 0, expired: 0, acceptanceRate: null, expiredShare: null, medianAnswerSeconds: null },
        delivery: { booked: 0, bookedWithoutStaff: 0, withoutStaffShare: null, medianPaidToRiderSeconds: null, ended: 0, failed: 0, failedShare: null },
        slotPrices: { events: 1, approvedVendors: 0, share: 0 },
        baskets: { placed: 0, multiBooth: 0, multiBoothShare: null, averageBooths: null, paid: 0, paidMultiBooth: 0, paidMultiBoothShare: null, paidAverageBooths: null },
        fees: { deliveries: [], bands: bandLabels.map((label) => ({ label, ...noFees })), total: noFees },
      });
    });

    // Two markets an hour ago. Kalachuchi: 7 orders (answered in 60, 120 declined, 180 and 30 s; one expired, one
    // waiting, one canceled before an answer), 3 paid; delivered at 3.46 km, failed, and one booked by GrabExpress
    // with no staff. Riverside: 1 order answered in 90 s, delivered at 1.5 km.
    async function marketDay() {
      const T = Date.now() - 3_600_000;
      const at = (s: number) => new Date(T + s * 1000);
      const riverside = await createLiveMarket(prisma);
      await prisma.event.update({ where: { id: market.event.id }, data: { name: 'Kalachuchi Weekday Market' } });
      await prisma.event.update({ where: { id: riverside.event.id }, data: { name: 'Riverside Night Market', slotPriceVisibility: 'approved_vendors' } });
      await prisma.vendorProfile.update({ where: { id: riverside.vendor.profile.id }, data: { shopName: 'Kalye Kicks' } });
      await readyEvent(prisma, market.organizer.profile.id, { status: 'draft', slotPriceVisibility: 'approved_vendors' });

      // The booth order and its market order (05 §4.1): payment, the fee and the distance sit on the market order.
      const order = async (m: LiveMarket, status: OrderStatus, data: Prisma.OrderUncheckedUpdateInput = {}, shared: Prisma.MarketOrderUncheckedUpdateInput = {}) => {
        const o = await createOrder(prisma, m, consumer.user.id, { status, placedAt: at(0) });
        await prisma.marketOrder.update({ where: { id: o.marketOrderId }, data: { placedAt: at(0), ...shared } });
        return prisma.order.update({ where: { id: o.id }, data });
      };
      const paid = (answer: number, pay: number) => ({ acceptedAt: at(answer), paidAt: at(pay) });
      const paidMarket = (answer: number, pay: number) => ({ paymentOpenedAt: at(answer), payBy: at(answer + 600), paidAt: at(pay) });
      const delivery = (marketOrderId: string, data: Omit<Prisma.DeliveryUncheckedCreateInput, 'marketOrderId'>) =>
        prisma.delivery.create({ data: { marketOrderId, quoteAmount: 65, ...data } });

      const a = await order(market, 'completed', { ...paid(60, 100), completedAt: at(900) }, paidMarket(60, 100));
      await order(market, 'declined', { declinedAt: at(120) });
      await order(market, 'expired', { expiredAt: at(300) });
      await order(market, 'placed');
      await order(market, 'canceled', { canceledAt: at(200) });
      // Paid first: the database wants the reason with the failed status.
      const f = await order(market, 'paid', { status: 'failed', ...paid(180, 200), subtotal: 850, commissionAmount: 85, failedAt: at(1200), failReason: 'Not delivered' }, paidMarket(180, 200));
      const g = await order(market, 'paid', paid(30, 40), paidMarket(30, 40));
      const h = await order(riverside, 'completed', { ...paid(90, 120), completedAt: at(1000) }, { ...paidMarket(90, 120), deliveryDistanceKm: 1.5, deliveryFee: 50 });

      const staffBooked = { provider: 'staff_maxim' as const, events: { create: [{ kind: 'job' as const, fromStatus: 'pending' as const, toStatus: 'needs_staff' as const }] } };
      await delivery(a.marketOrderId, { ...staffBooked, status: 'delivered', fareAmount: 82.5, bookedAt: at(150), riderAssignedAt: at(400), deliveredAt: at(900) });
      await delivery(f.marketOrderId, { ...staffBooked, status: 'failed', fareAmount: 70, bookedAt: at(250), riderAssignedAt: at(800), failedAt: at(1200) });
      await delivery(g.marketOrderId, { provider: 'grabexpress', status: 'booked', fareAmount: 60, bookedAt: at(60) });
      await delivery(h.marketOrderId, { ...staffBooked, status: 'delivered', quoteAmount: 50, fareAmount: 45, bookedAt: at(200), riderAssignedAt: at(570), deliveredAt: at(1000) });

      const yesterday = new Date(`${manilaParts(new Date(Date.now() - 86_400_000)).date}T00:00:00Z`);
      const today = new Date(`${manilaParts(new Date()).date}T00:00:00Z`);
      await prisma.marketViewCount.createMany({
        data: [
          { day: yesterday, eventId: market.event.id, count: 1 },
          { day: today, eventId: market.event.id, count: 2 },
          { day: today, eventId: market.event.id, productId: market.products[0].id, count: 2 },
          { day: today, eventId: riverside.event.id, count: 1 },
        ],
      });
      return { riverside };
    }

    it('works out H1 to H5 and the fee against the fare across all events, from the definitions in 01 §5.10', async () => {
      const { riverside } = await marketDay();

      const res = await counts();

      expect(res.status).toBe(200);
      expect(res.body.events).toEqual([
        { id: market.event.id, name: 'Kalachuchi Weekday Market' },
        { id: riverside.event.id, name: 'Riverside Night Market' },
      ]);
      // H1: visits summed over the days, and product sheets opened.
      expect(res.body.views).toEqual([
        { eventId: market.event.id, eventName: 'Kalachuchi Weekday Market', marketVisits: 3, productViews: 2 },
        { eventId: riverside.event.id, eventName: 'Riverside Night Market', marketVisits: 1, productViews: 0 },
      ]);
      // H2: every order placed, the paid ones (paid, completed, failed) and their average goods subtotal.
      expect(res.body.vendorOrders).toEqual([
        { eventId: market.event.id, eventName: 'Kalachuchi Weekday Market', shopName: "Lola's Ukay", orders: 7, paidOrders: 3, averageOrderValue: 1116.67 },
        { eventId: riverside.event.id, eventName: 'Riverside Night Market', shopName: 'Kalye Kicks', orders: 1, paidOrders: 1, averageOrderValue: 1250 },
      ]);
      // H3: of the 6 orders answered or expired, 4 accepted and 1 expired. Answers took 30, 60, 90, 120 and 180 s.
      expect(res.body.answers).toEqual({ accepted: 4, declined: 1, expired: 1, acceptanceRate: 4 / 6, expiredShare: 1 / 6, medianAnswerSeconds: 90 });
      // H4: 1 of 4 booked with no staff; riders 300, 450 and 600 s after payment; 1 of 3 ended deliveries failed.
      expect(res.body.delivery).toEqual({ booked: 4, bookedWithoutStaff: 1, withoutStaffShare: 0.25, medianPaidToRiderSeconds: 450, ended: 3, failed: 1, failedShare: 1 / 3 });
      // H5: Riverside of the two organizer events past draft.
      expect(res.body.slotPrices).toEqual({ events: 2, approvedVendors: 1, share: 0.5 });
      // Delivered only, the latest first. The difference is the fare minus the fee: what Troika absorbs.
      expect(res.body.fees.deliveries).toEqual([
        { orderNumber: 'MKT-0008', eventName: 'Riverside Night Market', distanceKm: 1.5, fee: 50, fare: 45 },
        { orderNumber: 'MKT-0001', eventName: 'Kalachuchi Weekday Market', distanceKm: 3.46, fee: 65, fare: 82.5 },
      ]);
      expect(res.body.fees.bands).toEqual([
        { label: 'Up to 2 km', deliveries: 1, averageFee: 50, averageFare: 45, averageDifference: -5 },
        { label: '2 to 5 km', deliveries: 1, averageFee: 65, averageFare: 82.5, averageDifference: 17.5 },
        ...bandLabels.slice(2).map((label) => ({ label, ...noFees })),
      ]);
      expect(res.body.fees.total).toEqual({ deliveries: 2, averageFee: 57.5, averageFare: 63.75, averageDifference: 6.25 });
    });

    // H6 (05 §1): market orders with two or more booths, of all placed and of the paid ones.
    it('works out H6, the baskets across booths', async () => {
      await marketDay();
      // The declined booth joins the paid order g's basket: 7 market orders, one with 2 booths, and it is paid.
      const paid = await prisma.order.findFirstOrThrow({ where: { status: 'paid' } });
      const declined = await prisma.order.findFirstOrThrow({ where: { status: 'declined' } });
      const tita = await addBooth(prisma, market, { slot: 1, shopName: 'Thrift Tita', product: { name: 'Rattan bag', price: 300 } });
      await prisma.order.update({ where: { id: declined.id }, data: { marketOrderId: paid.marketOrderId, vendorProfileId: tita.vendor.profile.id, slotAssignmentId: tita.assignment.id } });
      await prisma.marketOrder.delete({ where: { id: declined.marketOrderId } });

      const res = await counts();

      expect(res.body.baskets).toEqual({ placed: 7, multiBooth: 1, multiBoothShare: 1 / 7, averageBooths: 1.14, paid: 4, paidMultiBooth: 1, paidMultiBoothShare: 0.25, paidAverageBooths: 1.25 });
    });

    it('narrows everything but H5 to one event', async () => {
      await marketDay();

      const res = await counts(`?eventId=${market.event.id}`);

      expect(res.body.events).toHaveLength(2);
      expect(res.body.views).toEqual([{ eventId: market.event.id, eventName: 'Kalachuchi Weekday Market', marketVisits: 3, productViews: 2 }]);
      expect(res.body.vendorOrders.map((v: { shopName: string }) => v.shopName)).toEqual(["Lola's Ukay"]);
      expect(res.body.answers).toEqual({ accepted: 3, declined: 1, expired: 1, acceptanceRate: 0.6, expiredShare: 0.2, medianAnswerSeconds: 90 });
      expect(res.body.delivery).toEqual({ booked: 3, bookedWithoutStaff: 1, withoutStaffShare: 1 / 3, medianPaidToRiderSeconds: 450, ended: 2, failed: 1, failedShare: 0.5 });
      expect(res.body.slotPrices).toEqual({ events: 2, approvedVendors: 1, share: 0.5 });
      expect(res.body.fees.total).toEqual({ deliveries: 1, averageFee: 65, averageFare: 82.5, averageDifference: 17.5 });
      expect((await counts('?eventId=nope')).status).toBe(400);
    });
  });
});
