import type { INestApplication } from '@nestjs/common';
import { manilaInstant, manilaParts } from '@creavent/shared';
import sharp from 'sharp';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { PublicRefreshService } from '../../src/public/public-refresh.service.js';
import { agent, createTestApp, signInAs } from './app.js';
import { assignedSlot, eventParts, readyFile } from './applications.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { readyEvent } from './events.js';
import { addRole, createOrganizer, createProduct, createUser, createVendor } from './factories.js';
import { MemoryStorage } from './memory-storage.js';
import { createConsumer, createLiveMarket, createOrder } from './orders.js';

type Browser = ReturnType<typeof agent>;

// Feature F2, the vendor's product catalog (docs/event-shop/01-data-and-api.md
// §5.1 and §11, 02 P2).
describe('vendor products', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let storage: MemoryStorage;
  let refresh: ReturnType<typeof vi.spyOn>;
  let preloved: string;
  let food: string;
  let plants: string;

  beforeAll(async () => {
    prisma = createTestPrisma();
    const bySlug = async (slug: string) => (await prisma.category.findFirstOrThrow({ where: { slug } })).id;
    [preloved, food, plants] = await Promise.all([bySlug('preloved-clothing'), bySlug('food-and-drinks'), bySlug('plants')]);
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    storage = new MemoryStorage();
    app = await createTestApp(storage);
    refresh = vi.spyOn(app.get(PublicRefreshService), 'refresh').mockResolvedValue();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function vendor(categoryIds = [preloved, food]) {
    const v = await createVendor(prisma, categoryIds);
    return { ...v, browser: await signInAs(app, v.user.email) };
  }

  const input = (overrides: Record<string, unknown> = {}) => ({
    name: 'Denim jacket',
    description: "Levi's, size M, barely worn.",
    price: 450,
    categoryId: preloved,
    photoFileIds: [],
    ...overrides,
  });

  async function create(browser: Browser, overrides: Record<string, unknown> = {}) {
    const res = await browser.post('/api/vendor/products').send(input(overrides));
    expect(res.status).toBe(201);
    return res.body as { id: string; sortOrder: number };
  }

  // Midnight at the end of today in Manila.
  const nextManilaMidnight = (now: Date) => manilaInstant(manilaParts(new Date(now.getTime() + 86_400_000)).date, '00:00');

  describe('who can use them', () => {
    it('needs a signed-in user', async () => {
      expect((await agent(app).get('/api/vendor/products')).status).toBe(401);
    });

    it('refuses a user without the vendor role, and a vendor without a shop profile', async () => {
      const user = await createUser(prisma);
      const browser = await signInAs(app, user.email);
      expect((await browser.get('/api/vendor/products')).status).toBe(403);
      expect((await browser.post('/api/vendor/products').send(input())).status).toBe(403);

      await addRole(prisma, user.id, 'vendor');
      const res = await browser.get('/api/vendor/products');
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('Finish your shop profile first');
    });

    it('lets a suspended vendor see their list, but not change it', async () => {
      const { user, profile, browser } = await vendor();
      const product = await createProduct(prisma, profile.id);
      await prisma.userRole.update({ where: { userId_role: { userId: user.id, role: 'vendor' } }, data: { suspendedAt: new Date() } });

      const list = await browser.get('/api/vendor/products');
      expect(list.status).toBe(200);
      expect(list.body.suspended).toBe(true);
      expect(list.body.products).toHaveLength(1);

      expect((await browser.post('/api/vendor/products').send(input())).status).toBe(403);
      expect((await browser.put(`/api/vendor/products/${product.id}`).send(input())).status).toBe(403);
      expect((await browser.put(`/api/vendor/products/${product.id}/sold-out`).send({ soldOut: true })).status).toBe(403);
      expect((await browser.put('/api/vendor/products/sort').send({ productIds: [product.id] })).status).toBe(403);
      expect((await browser.delete(`/api/vendor/products/${product.id}`)).status).toBe(403);
      expect(refresh).not.toHaveBeenCalled();
    });

    it("answers Not found for another vendor's product", async () => {
      const other = await createVendor(prisma, [preloved]);
      const theirs = await createProduct(prisma, other.profile.id);
      const { browser } = await vendor();

      expect((await browser.put(`/api/vendor/products/${theirs.id}`).send(input())).status).toBe(404);
      expect((await browser.put(`/api/vendor/products/${theirs.id}/sold-out`).send({ soldOut: true })).status).toBe(404);
      expect((await browser.delete(`/api/vendor/products/${theirs.id}`)).status).toBe(404);
      const after = await prisma.product.findUniqueOrThrow({ where: { id: theirs.id } });
      expect(after).toMatchObject({ name: 'Denim jacket', soldOutUntil: null, deletedAt: null });
    });
  });

  describe('adding a product', () => {
    it('saves it listed, not sold out, in pesos, after the last product', async () => {
      const { profile, browser } = await vendor();
      await createProduct(prisma, profile.id, { name: 'Vintage tote' });

      const res = await browser.post('/api/vendor/products').send(input());

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        name: 'Denim jacket',
        description: "Levi's, size M, barely worn.",
        price: 450,
        currency: 'PHP',
        categoryId: preloved,
        categoryName: 'Preloved clothing',
        isActive: true,
        soldOut: false,
        soldOutUntil: null,
        orderable: true,
        notOrderableReason: null,
        photos: [],
        sortOrder: 1,
      });
      const row = await prisma.product.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row).toMatchObject({ vendorProfileId: profile.id, isActive: true, soldOutUntil: null, currency: 'PHP', deletedAt: null });
    });

    it('refuses a missing or invalid field, with a message on that field', async () => {
      const { browser } = await vendor();
      const refused = async (overrides: Record<string, unknown>, path: string, message: string) => {
        const res = await browser.post('/api/vendor/products').send(input(overrides));
        expect(res.status).toBe(400);
        expect(res.body.details).toContainEqual({ path, message });
      };

      await refused({ name: '  ' }, 'name', 'Enter the product name');
      await refused({ name: 'x'.repeat(81) }, 'name', 'Use at most 80 characters');
      await refused({ price: 0 }, 'price', 'Enter a price above ₱0');
      // Would round to ₱0.00 in numeric(10,2) and break products_price_check.
      await refused({ price: 0.000000001 }, 'price', 'Enter a price above ₱0');
      await refused({ price: 100_000 }, 'price', 'Use at most ₱99,999.99');
      await refused({ price: 1.234 }, 'price', 'Use at most 2 decimals');
      await refused({ description: 'x'.repeat(501) }, 'description', 'Use at most 500 characters');
      await refused({ categoryId: undefined }, 'categoryId', 'Pick a category');
      expect(await prisma.product.count()).toBe(0);
    });

    it('takes the longest name, the highest price and the longest description', async () => {
      const { browser } = await vendor();

      const res = await browser.post('/api/vendor/products').send(input({ name: 'x'.repeat(80), price: 99_999.99, description: 'y'.repeat(500) }));

      expect(res.status).toBe(201);
      expect(res.body.price).toBe(99_999.99);
    });

    it("refuses a category the vendor doesn't sell, or one that is no longer active", async () => {
      const { browser } = await vendor([preloved, plants]);

      const notMine = await browser.post('/api/vendor/products').send(input({ categoryId: food }));
      expect(notMine.status).toBe(400);
      expect(notMine.body.message).toBe("Pick one of your shop's categories");

      await prisma.category.update({ where: { id: plants }, data: { isActive: false } });
      try {
        expect((await browser.post('/api/vendor/products').send(input({ categoryId: plants }))).status).toBe(400);
      } finally {
        await prisma.category.update({ where: { id: plants }, data: { isActive: true } });
      }
    });

    it('saves up to 4 photos in order, the first as the cover', async () => {
      const { user, browser } = await vendor();
      const files = await Promise.all([1, 2, 3, 4].map(() => readyFile(prisma, user.id, 'product_photo')));
      const ids = files.map((f) => f.id);

      const res = await browser.post('/api/vendor/products').send(input({ photoFileIds: [ids[2], ids[0], ids[3], ids[1]] }));

      expect(res.status).toBe(201);
      expect(res.body.photos).toEqual([ids[2], ids[0], ids[3], ids[1]].map((id) => ({ id, url: `https://files.test/product_photo/${id}.webp` })));
      const photos = await prisma.productPhoto.findMany({ where: { productId: res.body.id }, orderBy: { sortOrder: 'asc' } });
      expect(photos.map((p) => [p.fileId, p.sortOrder])).toEqual([ids[2], ids[0], ids[3], ids[1]].map((id, i) => [id, i]));
    });

    it("refuses a fifth photo, a photo twice, someone else's photo, a vendor photo, and an unfinished upload", async () => {
      const { user, browser } = await vendor();
      const mine = await Promise.all([1, 2, 3, 4, 5].map(() => readyFile(prisma, user.id, 'product_photo')));
      const other = await createUser(prisma);
      const theirs = await readyFile(prisma, other.id, 'product_photo');
      const shopPhoto = await readyFile(prisma, user.id, 'vendor_photo');
      const pending = await prisma.file.create({
        data: { uploadedBy: user.id, purpose: 'product_photo', storageKey: 'product_photo/pending.webp', mimeType: 'image/png', sizeBytes: 10 },
      });

      const fifth = await browser.post('/api/vendor/products').send(input({ photoFileIds: mine.map((f) => f.id) }));
      expect(fifth.status).toBe(400);
      expect(fifth.body.details).toContainEqual({ path: 'photoFileIds', message: 'Add up to 4 photos' });
      expect((await browser.post('/api/vendor/products').send(input({ photoFileIds: [mine[0]!.id, mine[0]!.id] }))).status).toBe(400);
      for (const file of [theirs, shopPhoto, pending]) {
        const res = await browser.post('/api/vendor/products').send(input({ photoFileIds: [file.id] }));
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('This file cannot be used here');
      }
      expect(await prisma.product.count()).toBe(0);
    });

    it('refuses a 101st product, while deleted ones no longer count', async () => {
      const { profile, browser } = await vendor();
      const category = preloved;
      await prisma.product.createMany({
        data: Array.from({ length: 100 }, (_, i) => ({ vendorProfileId: profile.id, name: `Item ${i}`, price: 100, categoryId: category, sortOrder: i })),
      });

      const res = await browser.post('/api/vendor/products').send(input());
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('You have 100 products. Delete one to add another.');

      const one = await prisma.product.findFirstOrThrow({ where: { vendorProfileId: profile.id } });
      await prisma.product.update({ where: { id: one.id }, data: { deletedAt: new Date() } });
      expect((await browser.post('/api/vendor/products').send(input())).status).toBe(201);
    });

    it('marks a Food and drinks product as not orderable online', async () => {
      const { browser } = await vendor();

      const res = await browser.post('/api/vendor/products').send(input({ name: 'Cold brew', categoryId: food }));

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ orderable: false, notOrderableReason: 'category_excluded', categoryName: 'Food and drinks' });
    });
  });

  describe('the list', () => {
    it("lists the vendor's live products in their order, with the categories they can use", async () => {
      const { profile, browser } = await vendor([preloved, food]);
      const other = await createVendor(prisma, [preloved]);
      await createProduct(prisma, other.profile.id, { name: 'Not mine' });
      await createProduct(prisma, profile.id, { name: 'Denim jacket' });
      await createProduct(prisma, profile.id, { name: 'Deleted', deletedAt: new Date() });
      await createProduct(prisma, profile.id, { name: 'Vintage tote', isActive: false });
      await createProduct(prisma, profile.id, { name: 'Cold brew', categorySlug: 'food-and-drinks' });

      const res = await browser.get('/api/vendor/products');

      expect(res.status).toBe(200);
      expect(res.body.products.map((p: { name: string }) => p.name)).toEqual(['Denim jacket', 'Vintage tote', 'Cold brew']);
      expect(res.body.products[1]).toMatchObject({ isActive: false, orderable: false, notOrderableReason: 'inactive' });
      expect(res.body.categories).toEqual([
        { id: preloved, name: 'Preloved clothing', buyAtBooth: false },
        { id: food, name: 'Food and drinks', buyAtBooth: true },
      ]);
      expect(res.body.suspended).toBe(false);
    });
  });

  describe('editing a product', () => {
    it('saves the fields and keeps its place in the list', async () => {
      const { profile, browser } = await vendor();
      await createProduct(prisma, profile.id, { name: 'First' });
      const product = await createProduct(prisma, profile.id);

      const res = await browser.put(`/api/vendor/products/${product.id}`).send(input({ name: 'Denim jacket, light wash', price: 520.5, description: '' }));

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: product.id, name: 'Denim jacket, light wash', price: 520.5, description: null, sortOrder: 1 });
    });

    it('stops listing a product and lists it again', async () => {
      const { profile, browser } = await vendor();
      const product = await createProduct(prisma, profile.id);

      const stopped = await browser.put(`/api/vendor/products/${product.id}`).send(input({ isActive: false }));
      expect(stopped.body).toMatchObject({ isActive: false, orderable: false, notOrderableReason: 'inactive' });

      const again = await browser.put(`/api/vendor/products/${product.id}`).send(input({ isActive: true }));
      expect(again.body).toMatchObject({ isActive: true, orderable: true, notOrderableReason: null });
    });

    it('replaces the photos and retires the ones it drops', async () => {
      const { user, profile, browser } = await vendor();
      const [keep, drop, add] = await Promise.all([1, 2, 3].map(() => readyFile(prisma, user.id, 'product_photo')));
      const product = await createProduct(prisma, profile.id, { photoFileIds: [drop!.id, keep!.id] });

      const res = await browser.put(`/api/vendor/products/${product.id}`).send(input({ photoFileIds: [keep!.id, add!.id] }));

      expect(res.status).toBe(200);
      expect(res.body.photos.map((p: { id: string }) => p.id)).toEqual([keep!.id, add!.id]);
      expect((await prisma.file.findUniqueOrThrow({ where: { id: drop!.id } })).deletedAt).not.toBeNull();
      expect((await prisma.file.findUniqueOrThrow({ where: { id: keep!.id } })).deletedAt).toBeNull();
    });

    it("keeps a category the vendor no longer sells while it isn't changed", async () => {
      const { profile, browser } = await vendor([preloved, plants]);
      const product = await createProduct(prisma, profile.id, { categorySlug: 'plants' });
      const other = await createProduct(prisma, profile.id);
      await prisma.vendorProfileCategory.delete({ where: { vendorProfileId_categoryId: { vendorProfileId: profile.id, categoryId: plants } } });

      const stopped = await browser.put(`/api/vendor/products/${product.id}`).send(input({ categoryId: plants, isActive: false }));
      expect(stopped.status).toBe(200);
      expect(stopped.body).toMatchObject({ categoryId: plants, isActive: false });
      expect((await browser.put(`/api/vendor/products/${other.id}`).send(input({ categoryId: plants }))).status).toBe(400);
    });

    it("refuses a photo another product already uses", async () => {
      const { user, profile, browser } = await vendor();
      const photo = await readyFile(prisma, user.id, 'product_photo');
      const first = await createProduct(prisma, profile.id, { photoFileIds: [photo.id] });
      const second = await createProduct(prisma, profile.id);

      expect((await browser.post('/api/vendor/products').send(input({ photoFileIds: [photo.id] }))).status).toBe(400);
      const res = await browser.put(`/api/vendor/products/${second.id}`).send(input({ photoFileIds: [photo.id] }));
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('This file cannot be used here');
      expect((await browser.put(`/api/vendor/products/${first.id}`).send(input({ photoFileIds: [photo.id] }))).status).toBe(200);
    });

    it('answers Not found for a deleted product', async () => {
      const { profile, browser } = await vendor();
      const product = await createProduct(prisma, profile.id, { deletedAt: new Date() });

      expect((await browser.put(`/api/vendor/products/${product.id}`).send(input())).status).toBe(404);
      expect((await browser.put(`/api/vendor/products/${product.id}/sold-out`).send({ soldOut: true })).status).toBe(404);
      expect((await browser.delete(`/api/vendor/products/${product.id}`)).status).toBe(404);
    });
  });

  describe('Sold out today', () => {
    it('sets the next Manila midnight, and clears it', async () => {
      const { profile, browser } = await vendor();
      const product = await createProduct(prisma, profile.id);

      const before = new Date();
      const on = await browser.put(`/api/vendor/products/${product.id}/sold-out`).send({ soldOut: true });
      const after = new Date();

      expect(on.status).toBe(200);
      // shortcut: orders don't exist until B4, so nothing can be waiting yet.
      expect(on.body.waitingOrderCount).toBe(0);
      expect(on.body.product).toMatchObject({ soldOut: true, orderable: false, notOrderableReason: 'sold_out' });
      const until = new Date(on.body.product.soldOutUntil);
      expect([nextManilaMidnight(before).getTime(), nextManilaMidnight(after).getTime()]).toContain(until.getTime());
      expect(manilaParts(until).time).toBe('00:00');

      const off = await browser.put(`/api/vendor/products/${product.id}/sold-out`).send({ soldOut: false });
      expect(off.body.product).toMatchObject({ soldOut: false, soldOutUntil: null, orderable: true });
    });

    it('reads as not sold out once that midnight has passed, with nothing to clear it', async () => {
      const { profile, browser } = await vendor();
      await createProduct(prisma, profile.id, { soldOutUntil: new Date(Date.now() - 1000) });

      const res = await browser.get('/api/vendor/products');

      expect(res.body.products[0]).toMatchObject({ soldOut: false, orderable: true, notOrderableReason: null });
    });

    it('needs a yes or no', async () => {
      const { profile, browser } = await vendor();
      const product = await createProduct(prisma, profile.id);

      expect((await browser.put(`/api/vendor/products/${product.id}/sold-out`).send({})).status).toBe(400);
    });

    // For the warning on the row (02 P2, 01 §5.1): the vendor's new orders
    // that hold the product, not answered ones or another booth's.
    it('counts the placed orders that hold the product', async () => {
      const market = await createLiveMarket(prisma);
      const browser = await signInAs(app, market.vendor.user.email);
      await createOrder(prisma, market, (await createConsumer(prisma)).user.id);
      await createOrder(prisma, market, (await createConsumer(prisma)).user.id);
      await createOrder(prisma, market, (await createConsumer(prisma)).user.id, { status: 'declined' });
      const other = await createLiveMarket(prisma);
      await createOrder(prisma, other, (await createConsumer(prisma)).user.id);

      const res = await browser.put(`/api/vendor/products/${market.products[0].id}/sold-out`).send({ soldOut: true });
      expect(res.body.waitingOrderCount).toBe(2);
    });
  });

  describe('reordering', () => {
    it('saves the order it is given', async () => {
      const { profile, browser } = await vendor();
      const [a, b, c] = [await createProduct(prisma, profile.id, { name: 'A' }), await createProduct(prisma, profile.id, { name: 'B' }), await createProduct(prisma, profile.id, { name: 'C' })];
      await createProduct(prisma, profile.id, { name: 'Deleted', deletedAt: new Date() });

      // Move up on the third product swaps it with the second (02 P2).
      const res = await browser.put('/api/vendor/products/sort').send({ productIds: [a!.id, c!.id, b!.id] });

      expect(res.status).toBe(200);
      expect(res.body.products.map((p: { name: string }) => p.name)).toEqual(['A', 'C', 'B']);
      expect(res.body.products.map((p: { sortOrder: number }) => p.sortOrder)).toEqual([0, 1, 2]);
    });

    it("needs exactly the vendor's live products, each once", async () => {
      const { profile, browser } = await vendor();
      const a = await createProduct(prisma, profile.id, { name: 'A' });
      const b = await createProduct(prisma, profile.id, { name: 'B' });
      const deleted = await createProduct(prisma, profile.id, { deletedAt: new Date() });
      const theirs = await createProduct(prisma, (await createVendor(prisma, [preloved])).profile.id);

      for (const productIds of [[a.id], [a.id, b.id, deleted.id], [a.id, b.id, theirs.id], [a.id, a.id], [a.id, b.id, b.id]]) {
        const res = await browser.put('/api/vendor/products/sort').send({ productIds });
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Your products changed. Refresh and try again.');
      }
      const rows = await prisma.product.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { sortOrder: 'asc' } });
      expect(rows.map((r) => r.name)).toEqual(['A', 'B']);
    });
  });

  describe('deleting a product', () => {
    it('sets deleted_at, drops it from the list and retires its photos', async () => {
      const { user, profile, browser } = await vendor();
      const photo = await readyFile(prisma, user.id, 'product_photo');
      const product = await createProduct(prisma, profile.id, { photoFileIds: [photo.id] });

      const res = await browser.delete(`/api/vendor/products/${product.id}`);

      expect(res.status).toBe(204);
      expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).deletedAt).not.toBeNull();
      expect((await prisma.file.findUniqueOrThrow({ where: { id: photo.id } })).deletedAt).not.toBeNull();
      // So the cleanup job can remove the file: order items keep the name and price, not photos.
      expect(await prisma.productPhoto.count({ where: { productId: product.id } })).toBe(0);
      expect((await browser.get('/api/vendor/products')).body.products).toEqual([]);
    });
  });

  describe('refreshing public pages', () => {
    it('asks for the vendor page and the live events where their slot is confirmed, after each change', async () => {
      const organizer = await createOrganizer(prisma);
      const { profile, browser } = await vendor();
      const confirmedAt = async (overrides: Parameters<typeof readyEvent>[2]) => {
        const eventId = await readyEvent(prisma, organizer.profile.id, overrides);
        const parts = await eventParts(prisma, eventId);
        const { assignment } = await assignedSlot(prisma, { eventId, vendorProfileId: profile.id, categoryId: parts.preloved.id, slotId: parts.slots[0]!.id, organizerUserId: organizer.user.id });
        await prisma.slotAssignment.update({ where: { id: assignment.id }, data: { status: 'reserved' } });
        return eventId;
      };
      // A Manila day counted from today, at a Manila time.
      const day = (offset: number, time: string) => manilaInstant(manilaParts(new Date(Date.now() + offset * 86_400_000)).date, time);
      const live = await confirmedAt({ status: 'announced', startsAt: day(-1, '06:00'), endsAt: day(1, '23:00') });
      await confirmedAt({ status: 'announced', startsAt: day(-3, '06:00'), endsAt: day(-2, '23:00') });
      await confirmedAt({ status: 'open_to_vendors', startsAt: day(1, '06:00'), endsAt: day(2, '23:00') });
      const expected = [`vendor:${profile.id}`, `event:${live}`];

      const { id } = await create(browser);
      expect(refresh).toHaveBeenLastCalledWith(expected);
      refresh.mockClear();
      await browser.put(`/api/vendor/products/${id}`).send(input({ name: 'Denim jacket, light wash' }));
      expect(refresh).toHaveBeenLastCalledWith(expected);
      refresh.mockClear();
      await browser.put(`/api/vendor/products/${id}/sold-out`).send({ soldOut: true });
      expect(refresh).toHaveBeenLastCalledWith(expected);
      refresh.mockClear();
      await browser.put('/api/vendor/products/sort').send({ productIds: [id] });
      expect(refresh).toHaveBeenLastCalledWith(expected);
      refresh.mockClear();
      await browser.delete(`/api/vendor/products/${id}`);
      expect(refresh).toHaveBeenLastCalledWith(expected);
    });

    it('asks for nothing when a refused change saves nothing', async () => {
      const { browser } = await vendor();

      await browser.post('/api/vendor/products').send(input({ price: 0 }));
      await browser.post('/api/vendor/products').send(input({ categoryId: plants }));

      expect(refresh).not.toHaveBeenCalled();
    });
  });

  describe('product photos', () => {
    it('needs the vendor role to upload one, and stores it as WebP at most 800 px', async () => {
      const user = await createUser(prisma);
      const browser = await signInAs(app, user.email);
      const body = await sharp({ create: { width: 2000, height: 1500, channels: 3, background: '#c93c17' } }).png().toBuffer();
      const ask = () => browser.post('/api/files').send({ purpose: 'product_photo', mimeType: 'image/png', sizeBytes: body.length });

      expect((await ask()).status).toBe(403);
      await addRole(prisma, user.id, 'vendor');
      const asked = await ask();
      expect(asked.status).toBe(201);
      storage.upload(`incoming/${asked.body.fileId}`, body);
      const done = await browser.post(`/api/files/${asked.body.fileId}/complete`).send({});

      expect(done.status).toBe(201);
      expect(done.body).toMatchObject({ purpose: 'product_photo', width: 800, height: 600 });
      const stored = storage.objects.get(`public/product_photo/${asked.body.fileId}.webp`);
      expect((await sharp(stored!.body).metadata()).format).toBe('webp');
    });
  });

  describe('the database', () => {
    it('refuses a product priced at ₱0 or less', async () => {
      const { profile } = await createVendor(prisma);

      await expect(prisma.product.create({ data: { vendorProfileId: profile.id, name: 'Free tote', price: 0, categoryId: preloved, sortOrder: 0 } })).rejects.toThrow(/products_price_check/);
    });
  });
});
