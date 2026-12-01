import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { EventStatus, PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp, signInAs } from './app.js';
import { assignedSlot, eventParts, readyFile } from './applications.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { readyEvent } from './events.js';
import { createOrganizer, createProduct, createVendor } from './factories.js';

// Feature F3, the market's online page data (docs/event-shop/01-data-and-api.md
// §5.2 and §11, 02 P3). Browse only (B3b): ordering fields come with B4.
describe('the public market data', () => {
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
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const market = (slug: string) => request(app.getHttpServer()).get(`/api/public/events/${slug}/market`);

  async function event(status: EventStatus = 'announced', extra: Parameters<typeof readyEvent>[2] = {}) {
    const organizer = await createOrganizer(prisma);
    const id = await readyEvent(prisma, organizer.profile.id, { status, ...extra });
    const e = await prisma.event.findUniqueOrThrow({ where: { id } });
    return { organizer, id, slug: e.slug };
  }

  // A vendor with a slot at the event, reserved unless told otherwise.
  async function vendorAt(e: { id: string; organizer: { user: { id: string } } }, slots: number[], shopName: string, status: 'reserved' | 'assigned' | 'released' = 'reserved') {
    const parts = await eventParts(prisma, e.id);
    const vendor = await createVendor(prisma, [parts.preloved.id, parts.food.id]);
    await prisma.vendorProfile.update({ where: { id: vendor.profile.id }, data: { shopName } });
    const s = await assignedSlot(prisma, {
      eventId: e.id,
      vendorProfileId: vendor.profile.id,
      categoryId: parts.preloved.id,
      slotId: parts.slots[slots[0]!]!.id,
      slotIds: slots.map((n) => parts.slots[n]!.id),
      organizerUserId: e.organizer.user.id,
    });
    if (status !== 'assigned') {
      await prisma.slotAssignment.update({
        where: { id: s.assignment.id },
        data: status === 'reserved' ? { status, reservedAt: new Date() } : { status, endedAt: new Date(), endedReason: 'Released by the vendor' },
      });
    }
    return vendor;
  }

  it('lists the vendors with a reserved slot, in slot order, with their listed products', async () => {
    const e = await event();
    // Reserved second slot first, so the order comes from the slots, not the rows.
    const habi = await vendorAt(e, [2], 'Habi Mindanao');
    const lola = await vendorAt(e, [0, 1], "Lola's Ukay");
    const photo = await readyFile(prisma, lola.user.id, 'product_photo');
    const jacket = await createProduct(prisma, lola.profile.id, { name: 'Denim jacket', price: 450, photoFileIds: [photo.id] });
    await prisma.product.update({ where: { id: jacket.id }, data: { description: 'Light wash, size M.' } });
    const until = new Date(Date.now() + 3_600_000);
    await createProduct(prisma, lola.profile.id, { name: 'Corduroy pants', price: 350, soldOutUntil: until });
    await createProduct(prisma, lola.profile.id, { name: 'Floral midi dress', isActive: false });
    await createProduct(prisma, lola.profile.id, { name: 'Knit cardigan', deletedAt: new Date() });
    await createProduct(prisma, habi.profile.id, { name: 'Cold brew', price: 120, categorySlug: 'food-and-drinks' });

    const res = await market(e.slug);

    expect(res.status).toBe(200);
    expect(res.body.market).toMatchObject({ eventId: e.id, slug: e.slug, status: 'announced' });
    expect(res.body.market.vendors).toEqual([
      {
        vendorProfileId: lola.profile.id,
        shopName: "Lola's Ukay",
        slug: lola.profile.slug,
        avatarUrl: null,
        slotLabel: 'A-01, A-02',
        categories: ['Preloved clothing'],
        products: [
          {
            id: jacket.id,
            name: 'Denim jacket',
            description: 'Light wash, size M.',
            price: 450,
            currency: 'PHP',
            categoryName: 'Preloved clothing',
            photoUrls: [expect.stringContaining(photo.storageKey)],
            soldOutUntil: null,
            orderableCategory: true,
          },
          expect.objectContaining({ name: 'Corduroy pants', soldOutUntil: until.toISOString(), photoUrls: [] }),
        ],
      },
      expect.objectContaining({
        shopName: 'Habi Mindanao',
        slotLabel: 'B-01',
        // Food and drinks is in ORDER_EXCLUDED_CATEGORY_SLUGS: shown, marked "Buy at the booth".
        products: [expect.objectContaining({ name: 'Cold brew', categoryName: 'Food and drinks', orderableCategory: false })],
      }),
    ]);
  });

  it('leaves out vendors without a reserved slot, and suspended or deleted vendors', async () => {
    const e = await event();
    const unpaid = await vendorAt(e, [0], 'Unpaid Shop', 'assigned');
    const released = await vendorAt(e, [1], 'Released Shop', 'released');
    const suspended = await vendorAt(e, [2], 'Suspended Shop');
    for (const v of [unpaid, released, suspended]) await createProduct(prisma, v.profile.id);
    await prisma.userRole.update({ where: { userId_role: { userId: suspended.user.id, role: 'vendor' } }, data: { suspendedAt: new Date() } });
    const e2 = await event();
    const deleted = await vendorAt(e2, [0], 'Deleted Shop');
    await createProduct(prisma, deleted.profile.id);
    await prisma.user.update({ where: { id: deleted.user.id }, data: { deletedAt: new Date() } });

    expect((await market(e.slug)).body.market.vendors).toEqual([]);
    expect((await market(e2.slug)).body.market.vendors).toEqual([]);
  });

  // The market and its Shop online card agree on who is shown: a booth
  // links to the vendor page, which needs a slug and the vendor role.
  it('leaves out a vendor without a page, and then offers no Shop online for them', async () => {
    const e = await event();
    const noSlug = await vendorAt(e, [0], 'No Slug Shop');
    const noRole = await vendorAt(e, [1], 'No Role Shop');
    for (const v of [noSlug, noRole]) await createProduct(prisma, v.profile.id);
    await prisma.vendorProfile.update({ where: { id: noSlug.profile.id }, data: { slug: null } });
    await prisma.userRole.delete({ where: { userId_role: { userId: noRole.user.id, role: 'vendor' } } });

    expect((await market(e.slug)).body.market.vendors).toEqual([]);
    expect((await request(app.getHttpServer()).get(`/api/public/events/${e.slug}`)).body.page.event.shopOnline).toBe(false);
  });

  it('lists a reserved vendor with no listed products, with an empty product list', async () => {
    const e = await event();
    const v = await vendorAt(e, [0], 'Paper Bayani');
    await createProduct(prisma, v.profile.id, { isActive: false });

    const res = await market(e.slug);

    expect(res.body.market.vendors).toEqual([expect.objectContaining({ shopName: 'Paper Bayani', products: [] })]);
  });

  it('answers a completed market, which stays browsable', async () => {
    const e = await event('completed');

    const res = await market(e.slug);

    expect(res.status).toBe(200);
    expect(res.body.market.status).toBe('completed');
  });

  it('is Not found for drafts, hidden, open to vendors, canceled and pop-up events, and a missing slug', async () => {
    const draft = await event('draft');
    const hidden = await event('announced', { moderationState: 'hidden' });
    const open = await event('open_to_vendors');
    const canceled = await event('canceled');
    const host = await createVendor(prisma);
    const type = await prisma.eventType.findFirstOrThrow({ where: { slug: 'pop-up' } });
    const popup = await prisma.event.create({
      data: {
        hostVendorProfileId: host.profile.id,
        eventTypeId: type.id,
        name: "Lola's Ukay at Pandan Lane Café",
        slug: 'lolas-ukay-pop-up',
        startsAt: new Date('2027-01-15T09:00:00Z'),
        endsAt: new Date('2027-01-15T15:00:00Z'),
        status: 'announced',
        announcedAt: new Date(),
        applicationsOpen: false,
      },
    });
    await createProduct(prisma, host.profile.id);

    for (const slug of [draft.slug, hidden.slug, open.slug, canceled.slug, popup.slug, 'no-such-event']) {
      expect((await market(slug)).status, slug).toBe(404);
    }
  });

  it('lists the event, its organizer and each reserved vendor in its cache tags', async () => {
    const e = await event();
    const v = await vendorAt(e, [0], "Lola's Ukay");

    const res = await market(e.slug);

    expect(res.body.tags).toEqual(expect.arrayContaining([`event:${e.id}`, `organizer:${e.organizer.profile.id}`, `vendor:${v.profile.id}`]));
  });

  // The way in: the Shop online card and the listing tag (02 P3, §3.1).
  it('offers Shop online on the event page, the vendor view and the listing card once a reserved vendor lists a product', async () => {
    const e = await event();
    const lola = await vendorAt(e, [0], "Lola's Ukay");
    const viewer = await createVendor(prisma);
    const browser = await signInAs(app, viewer.user.email);
    const flags = async () => ({
      page: (await request(app.getHttpServer()).get(`/api/public/events/${e.slug}`)).body.page.event.shopOnline,
      vendorView: (await browser.get(`/api/events/${e.slug}`)).body.event.shopOnline,
      card: (await request(app.getHttpServer()).get('/api/public/events')).body.events.find((c: { slug: string }) => c.slug === e.slug).shopOnline,
    });
    const off = { page: false, vendorView: false, card: false };

    expect(await flags()).toEqual(off);
    const product = await createProduct(prisma, lola.profile.id, { isActive: false });
    expect(await flags()).toEqual(off);
    await prisma.product.update({ where: { id: product.id }, data: { isActive: true } });
    expect(await flags()).toEqual({ page: true, vendorView: true, card: true });
    await prisma.userRole.update({ where: { userId_role: { userId: lola.user.id, role: 'vendor' } }, data: { suspendedAt: new Date() } });
    expect(await flags()).toEqual(off);
  });

  it('never offers Shop online on a completed event or a pop-up', async () => {
    const e = await event('completed');
    await createProduct(prisma, (await vendorAt(e, [0], "Lola's Ukay")).profile.id);
    const host = await createVendor(prisma);
    await createProduct(prisma, host.profile.id);
    const type = await prisma.eventType.findFirstOrThrow({ where: { slug: 'pop-up' } });
    const popup = await prisma.event.create({
      data: {
        hostVendorProfileId: host.profile.id,
        eventTypeId: type.id,
        name: "Lola's Ukay at Pandan Lane Café",
        slug: 'lolas-ukay-pop-up',
        startsAt: new Date('2027-01-15T09:00:00Z'),
        endsAt: new Date('2027-01-15T15:00:00Z'),
        status: 'announced',
        announcedAt: new Date(),
        applicationsOpen: false,
      },
    });

    for (const slug of [e.slug, popup.slug]) {
      expect((await request(app.getHttpServer()).get(`/api/public/events/${slug}`)).body.page.event.shopOnline, slug).toBe(false);
    }
    const cards = (await request(app.getHttpServer()).get('/api/public/events')).body.events;
    expect(cards.find((c: { slug: string }) => c.slug === popup.slug).shopOnline).toBe(false);
  });

  // Only flea markets and bazaars have an online page (02 P3, §3.1): an
  // organizer's event of the Pop-up type has none, slots or not.
  it("has no market page and no Shop online for an organizer's event of the Pop-up type", async () => {
    const e = await event();
    await createProduct(prisma, (await vendorAt(e, [0], "Lola's Ukay")).profile.id);
    const popupType = await prisma.eventType.findFirstOrThrow({ where: { slug: 'pop-up' } });
    await prisma.event.update({ where: { id: e.id }, data: { eventTypeId: popupType.id } });
    const bazaar = await event();
    await createProduct(prisma, (await vendorAt(bazaar, [0], 'Habi Mindanao')).profile.id);
    const bazaarType = await prisma.eventType.findFirstOrThrow({ where: { slug: 'bazaar' } });
    await prisma.event.update({ where: { id: bazaar.id }, data: { eventTypeId: bazaarType.id } });
    const viewer = await createVendor(prisma);
    const browser = await signInAs(app, viewer.user.email);
    const cards = (await request(app.getHttpServer()).get('/api/public/events')).body.events;
    const flags = async (slug: string) => ({
      market: (await market(slug)).status,
      page: (await request(app.getHttpServer()).get(`/api/public/events/${slug}`)).body.page.event.shopOnline,
      vendorView: (await browser.get(`/api/events/${slug}`)).body.event.shopOnline,
      card: cards.find((c: { slug: string }) => c.slug === slug).shopOnline,
    });

    expect(await flags(e.slug)).toEqual({ market: 404, page: false, vendorView: false, card: false });
    expect(await flags(bazaar.slug)).toEqual({ market: 200, page: true, vendorView: true, card: true });
  });

  it('never shows contact details or slot prices', async () => {
    const e = await event();
    const v = await vendorAt(e, [2], "Lola's Ukay");
    await prisma.user.update({ where: { id: v.user.id }, data: { phone: '+639000000099' } });
    await createProduct(prisma, v.profile.id);

    const body = JSON.stringify((await market(e.slug)).body);

    // No mobile or GCash number, stored (+639...) or as typed (0900 000 1093), as public-event.int-spec.ts checks.
    expect(body).not.toMatch(/\+639\d{9}|09\d{2} \d{3} \d{4}/);
    // Key names, not amounts: digits can turn up inside ids.
    for (const secret of [v.user.email, 'phone', 'email', 'priceLocked', 'feeRange', 'defaultSlotPrice', 'amountDue']) expect(body).not.toContain(secret);
  });
});
