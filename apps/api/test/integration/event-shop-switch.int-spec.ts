import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createUser } from './factories.js';
import { createLiveMarket, createConsumer, createOrder } from './orders.js';

// The beta hides the event shop behind EVENT_SHOP_ENABLED (docs/beta-plan.md, step 2): with it off the shop's
// endpoints answer not found and the public data says there's no shop. With it on, as in every other test
// file, the shop works as before.
describe('the event shop switch', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    app = await createTestApp();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function setup() {
    const market = await createLiveMarket(prisma);
    const consumer = await createConsumer(prisma);
    const order = await createOrder(prisma, market, consumer.user.id);
    const admin = await createUser(prisma, { isAdmin: true });
    return { market, order, admin: await signInAs(app, admin.email) };
  }

  it("answers not found for every shop endpoint when it's off", async () => {
    const { market, order, admin } = await setup();
    const slug = market.event.slug;
    const id = order.id;
    const product = market.products[0].id;
    vi.stubEnv('EVENT_SHOP_ENABLED', 'false');

    const routes: [string, string][] = [
      ['get', `/api/public/events/${slug}/market`],
      ['post', `/api/public/events/${slug}/market/views`],
      ['get', `/api/events/${slug}/ordering`],
      ['post', `/api/events/${slug}/orders/quote`],
      ['post', `/api/events/${slug}/orders`],
      ['get', '/api/orders'],
      ['get', `/api/orders/${id}`],
      ['post', `/api/orders/${id}/cancel`],
      ['post', `/api/orders/${id}/pay`],
      ['post', `/api/orders/${id}/payment/check`],
      ['post', `/api/orders/${id}/extend-payment`],
      ['post', '/api/webhooks/maya'],
      ['get', '/api/vendor/orders'],
      ['get', `/api/vendor/orders/${id}`],
      ['post', `/api/vendor/orders/${id}/accept`],
      ['post', `/api/vendor/orders/${id}/decline`],
      ['post', `/api/vendor/orders/${id}/cancel`],
      ['post', `/api/vendor/orders/${id}/cannot-hand-over`],
      ['put', '/api/vendor/ordering'],
      ['get', '/api/vendor/products'],
      ['post', '/api/vendor/products'],
      ['put', '/api/vendor/products/sort'],
      ['put', `/api/vendor/products/${product}`],
      ['put', `/api/vendor/products/${product}/sold-out`],
      ['delete', `/api/vendor/products/${product}`],
      ['put', `/api/organizer/events/${market.event.id}/ordering`],
      ['get', '/api/me/addresses'],
      ['get', '/api/me/addresses/search?q=Matina'],
      ['post', '/api/me/addresses/locate'],
      ['post', '/api/me/addresses'],
      ['put', `/api/me/addresses/${id}`],
      ['post', `/api/me/addresses/${id}/default`],
      ['delete', `/api/me/addresses/${id}`],
      ['post', `/api/admin/orders/${order.marketOrderId}/booths/${id}/fail`],
      ['get', '/api/admin/refunds'],
      ['post', `/api/admin/refunds/${id}/record`],
      ['get', '/api/admin/deliveries'],
      ['get', `/api/admin/deliveries/${id}`],
      ['post', `/api/admin/deliveries/${id}/actions`],
      ['get', '/api/admin/counts'],
    ];
    const answers = await Promise.all(
      routes.map(
        async ([method, path]) =>
          `${method} ${path} ${(await (admin as unknown as Record<string, (p: string) => request.Test>)[method]!(path)).status}`,
      ),
    );
    expect(answers).toEqual(
      routes.map(([method, path]) => `${method} ${path} 404`),
    );
  });

  it("answers as before when it's on", async () => {
    const { market, admin } = await setup();
    for (const path of [
      `/api/public/events/${market.event.slug}/market`,
      '/api/orders',
      '/api/me/addresses',
      '/api/admin/deliveries',
      '/api/admin/refunds',
      '/api/admin/counts',
    ]) {
      expect((await admin.get(path)).status, path).toBe(200);
    }
  });

  it("says there's no shop in the public data when it's off", async () => {
    const { market, admin } = await setup();
    const slug = market.event.slug;
    const shopData = async () => ({
      card: (
        await request(app.getHttpServer()).get('/api/public/events')
      ).body.events.find((c: { slug: string }) => c.slug === slug).shopOnline,
      page: (
        await request(app.getHttpServer()).get(`/api/public/events/${slug}`)
      ).body.page.event.shopOnline,
      vendorView: (await admin.get(`/api/events/${slug}`)).body.event
        .shopOnline,
      catalog: (
        await request(app.getHttpServer()).get(
          `/api/public/vendors/${market.vendor.profile.slug}`,
        )
      ).body.catalog.length,
    });
    expect(await shopData()).toEqual({
      card: true,
      page: true,
      vendorView: true,
      catalog: 2,
    });

    vi.stubEnv('EVENT_SHOP_ENABLED', 'false');

    expect(await shopData()).toEqual({
      card: false,
      page: false,
      vendorView: false,
      catalog: 0,
    });
  });
});
