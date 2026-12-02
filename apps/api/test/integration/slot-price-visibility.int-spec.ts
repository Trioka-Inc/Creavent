import { readdir, readFile } from 'node:fs/promises';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { agent, createTestApp, signInAs } from './app.js';
import { assignedSlot, eventParts, readyFile, submittedApplication } from './applications.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { readyEvent } from './events.js';
import { addRole, createOrganizer, createUser, createVendor } from './factories.js';

type Browser = ReturnType<typeof agent>;

// Every key named feeRange or price, anywhere in a response body.
function priceKeys(value: unknown, path = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => priceKeys(v, `${path}[${i}]`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, v]) => [
    ...(key === 'feeRange' || key === 'price' ? [`${path}.${key}`] : []),
    ...priceKeys(v, `${path}.${key}`),
  ]);
}

// Slot price privacy, F1 (docs/event-shop/01-data-and-api.md §4, §11; 02 P1).
describe('slot price visibility', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let preloved: string;

  beforeAll(async () => {
    prisma = createTestPrisma();
    preloved = (await prisma.category.findFirstOrThrow({ where: { slug: 'preloved-clothing' } })).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // A day n days from today, so the events show in Browse events.
  const manilaDate = (n: number) => new Date(Date.now() + 8 * 3_600_000 + n * 86_400_000).toISOString().slice(0, 10);
  const dates = { startsAt: new Date(`${manilaDate(20)}T09:00:00+08:00`), endsAt: new Date(`${manilaDate(21)}T17:00:00+08:00`) };

  // An account that also sells: the vendor role and a shop profile.
  async function alsoVendor(userId: string) {
    await addRole(prisma, userId, 'vendor', { onboardingStep: 4 });
    return prisma.vendorProfile.create({ data: { userId, shopName: 'Side shop', slug: `side-${userId.slice(0, 8)}`, categories: { create: [{ categoryId: preloved }] } } });
  }

  describe('who sees prices', () => {
    type Viewer = {
      browser: Browser;
      // The viewer's application at each event, for the change-of-plans list.
      applications: Partial<Record<'open' | 'priv', string>>;
    };
    let events: Record<'open' | 'priv' | 'other', { id: string; slug: string }>;
    const viewers: Record<string, Viewer> = {};

    // One market of each setting, both announced, accepting applications and
    // letting vendors pick a preferred slot, so every endpoint has prices.
    beforeAll(async () => {
      await resetDatabase(prisma);
      app = await createTestApp();
      const organizer = await createOrganizer(prisma, { displayName: 'Balik-Gamit Davao' });
      const make = async (name: string, slotPriceVisibility: 'all_vendors' | 'approved_vendors') => {
        const id = await readyEvent(prisma, organizer.profile.id, { status: 'announced', slotMode: 'vendor_preference', name, slotPriceVisibility, ...dates });
        return { id, slug: (await prisma.event.findUniqueOrThrow({ where: { id } })).slug };
      };
      events = { open: await make('Open prices market', 'all_vendors'), priv: await make('Private prices market', 'approved_vendors'), other: await make('Other market', 'approved_vendors') };
      // Each assigned vendor gets the next slot, as two can't hold one.
      let nextSlot = 0;
      const slotsOf = async (eventId: string) => prisma.slot.findMany({ where: { eventId }, orderBy: { sortOrder: 'asc' } });

      // A vendor with the given application at both markets.
      const vendorWith = async (status: 'submitted' | 'approved' | 'declined' | 'withdrawn' | 'removed' | 'assigned' | 'reserved' | null, options: { suspended?: boolean; at?: ('open' | 'priv' | 'other')[] } = {}) => {
        const vendor = await createVendor(prisma, [preloved]);
        if (options.suspended) await prisma.userRole.updateMany({ where: { userId: vendor.user.id, role: 'vendor' }, data: { suspendedAt: new Date() } });
        const applications: Viewer['applications'] = {};
        const slotIndex = status === 'assigned' || status === 'reserved' ? nextSlot++ : 0;
        for (const key of options.at ?? ['open', 'priv']) {
          if (status === null) break;
          const eventId = events[key].id;
          let applicationId: string;
          if (status === 'assigned' || status === 'reserved') {
            const { application, assignment } = await assignedSlot(prisma, { eventId, vendorProfileId: vendor.profile.id, categoryId: preloved, slotId: (await slotsOf(eventId))[slotIndex].id, organizerUserId: organizer.user.id });
            if (status === 'reserved') await prisma.slotAssignment.update({ where: { id: assignment.id }, data: { status: 'reserved' } });
            applicationId = application.id;
          } else {
            const a = await submittedApplication(prisma, { eventId, vendorProfileId: vendor.profile.id, categoryId: preloved });
            if (status !== 'submitted') await prisma.application.update({ where: { id: a.id }, data: { status, ...(status === 'removed' ? { canReapply: true } : {}) } });
            applicationId = a.id;
          }
          if (key !== 'other') applications[key] = applicationId;
        }
        return { browser: await signInAs(app, vendor.user.email), applications };
      };
      viewers.signedOut = { browser: agent(app), applications: {} };
      viewers.noRole = { browser: await signInAs(app, (await createUser(prisma)).email), applications: {} };
      const roleOnly = await createUser(prisma);
      await addRole(prisma, roleOnly.id, 'vendor');
      viewers.roleNoProfile = { browser: await signInAs(app, roleOnly.email), applications: {} };
      viewers.noApplication = await vendorWith(null);
      viewers.submitted = await vendorWith('submitted');
      viewers.approved = await vendorWith('approved');
      viewers.assigned = await vendorWith('assigned');
      viewers.reserved = await vendorWith('reserved');
      viewers.declined = await vendorWith('declined');
      viewers.withdrawn = await vendorWith('withdrawn');
      viewers.removed = await vendorWith('removed');
      viewers.approvedElsewhere = await vendorWith('approved', { at: ['other'] });
      viewers.suspendedNoApplication = await vendorWith(null, { suspended: true });
      viewers.suspendedApproved = await vendorWith('approved', { suspended: true });
      const rival = await createOrganizer(prisma, { displayName: 'Rival Markets' });
      await alsoVendor(rival.user.id);
      viewers.rival = { browser: await signInAs(app, rival.user.email), applications: {} };
      await alsoVendor(organizer.user.id);
      viewers.organizer = { browser: await signInAs(app, organizer.user.email), applications: {} };
      const admin = await createUser(prisma, { isAdmin: true });
      await alsoVendor(admin.id);
      viewers.admin = { browser: await signInAs(app, admin.email), applications: {} };
    });

    afterAll(async () => {
      await app.close();
    });

    // What a response must hold: prices, no price keys at all, or a refusal.
    type Expect = 'prices' | 'hidden' | number;

    async function check(res: { status: number; body: unknown }, expected: Expect, prices: (body: never) => unknown[]) {
      if (typeof expected === 'number') return expect(res.status).toBe(expected);
      expect(res.status).toBe(200);
      const body = res.body as { pricesHidden?: boolean };
      if (expected === 'hidden') {
        expect(body.pricesHidden).toBe(true);
        expect(priceKeys(body)).toEqual([]);
      } else {
        expect(body.pricesHidden).toBe(false);
        expect(prices(body as never)).toEqual(expect.arrayContaining([expect.anything()]));
        expect(prices(body as never).every((p) => p !== undefined && p !== null)).toBe(true);
      }
    }

    const browse = async (v: Viewer, key: 'open' | 'priv', expected: Expect) => {
      const res = await v.browser.get('/api/vendor/events');
      if (typeof expected === 'number') return expect(res.status).toBe(expected);
      const card = res.body.events.find((e: { slug: string }) => e.slug === events[key].slug);
      await check({ status: res.status, body: card }, expected, (c: { feeRange: string }) => [c.feeRange]);
    };
    const page = async (v: Viewer, key: 'open' | 'priv', expected: Expect | 'public', query = '') => {
      const res = await v.browser.get(`/api/events/${events[key].slug}${query}`);
      if (expected === 'public') {
        expect(res.status).toBe(200);
        expect(res.body.view).toBe('public');
        return expect(priceKeys(res.body)).toEqual([]);
      }
      if (typeof expected !== 'number') expect(res.body.view).toBe('vendor');
      await check({ status: res.status, body: res.body.event }, expected, (e: { summary: { feeRange: string }; slotGroups: { feeRange: string }[] }) => [
        e.summary.feeRange,
        ...e.slotGroups.map((g) => g.feeRange),
      ]);
    };
    const form = async (v: Viewer, key: 'open' | 'priv', expected: Expect) =>
      check(await v.browser.get(`/api/vendor/events/${events[key].slug}/apply`), expected, (f: { slotGroups: { slots: { price: number }[] }[] }) =>
        f.slotGroups.flatMap((g) => g.slots.map((s) => s.price)),
      );
    const slots = async (v: Viewer, key: 'open' | 'priv', expected: Expect) =>
      check(await v.browser.get(`/api/vendor/applications/${v.applications[key]}/slots`), expected, (f: { slotGroups: { slots: { price: number }[] }[] }) =>
        f.slotGroups.flatMap((g) => g.slots.map((s) => s.price)),
      );

    it('shows the public view, with no prices, to the signed out and users with no role', async () => {
      for (const v of [viewers.signedOut, viewers.noRole]) {
        await page(v, 'open', 'public');
        await page(v, 'priv', 'public');
        await form(v, 'priv', v === viewers.signedOut ? 401 : 403);
      }
      await browse(viewers.signedOut, 'priv', 401);
    });

    it('hides prices from a vendor role with no profile on approved_vendors events only', async () => {
      await page(viewers.roleNoProfile, 'open', 'prices');
      await page(viewers.roleNoProfile, 'priv', 'hidden');
    });

    // The rows of 01 §11 for vendors: all_vendors always shows prices; on
    // approved_vendors only an approved application does.
    it.each([
      ['noApplication', 'hidden'],
      ['submitted', 'hidden'],
      ['approved', 'prices'],
      ['assigned', 'prices'],
      ['reserved', 'prices'],
      ['declined', 'hidden'],
      ['withdrawn', 'hidden'],
      ['removed', 'hidden'],
      ['approvedElsewhere', 'hidden'],
      ['rival', 'hidden'],
    ] as const)('%s: prices on all_vendors, %s on approved_vendors, on every vendor endpoint', async (name, priv) => {
      const v = viewers[name];
      await browse(v, 'open', 'prices');
      await browse(v, 'priv', priv);
      await page(v, 'open', 'prices');
      await page(v, 'priv', priv);
      await form(v, 'open', 'prices');
      await form(v, 'priv', priv);
      if (v.applications.open) await slots(v, 'open', 'prices');
      if (v.applications.priv) await slots(v, 'priv', priv);
    });

    it("shows the event's organizer prices, except in Preview as vendor on approved_vendors events", async () => {
      const v = viewers.organizer;
      await browse(v, 'priv', 'prices');
      await form(v, 'priv', 'prices');
      await page(v, 'priv', 'public');
      await page(v, 'open', 'prices', '?as=vendor');
      await page(v, 'priv', 'hidden', '?as=vendor');
    });

    it('shows admins every price, in the preview too', async () => {
      const v = viewers.admin;
      await browse(v, 'priv', 'prices');
      await form(v, 'priv', 'prices');
      await page(v, 'open', 'prices');
      await page(v, 'priv', 'prices');
      await page(v, 'priv', 'prices', '?as=vendor');
    });

    it('lets a suspended vendor browse, with prices by their application', async () => {
      await browse(viewers.suspendedNoApplication, 'open', 'prices');
      await browse(viewers.suspendedNoApplication, 'priv', 'hidden');
      await browse(viewers.suspendedApproved, 'priv', 'prices');
      await page(viewers.suspendedApproved, 'priv', 'public');
    });

    it('keeps price fields out of the public endpoints', async () => {
      for (const key of ['open', 'priv'] as const) {
        const res = await agent(app).get(`/api/public/events/${events[key].slug}`);
        expect(res.status).toBe(200);
        expect(priceKeys(res.body)).toEqual([]);
      }
      const listing = await agent(app).get('/api/public/events');
      expect(listing.status).toBe(200);
      expect(listing.body.events.length).toBeGreaterThan(0);
      expect(priceKeys(listing.body)).toEqual([]);
    });
  });

  // The organizer's decision changes what the same viewer gets (02 P1, acceptance criteria).
  describe('when the organizer decides', () => {
    beforeEach(async () => {
      await resetDatabase(prisma);
      app = await createTestApp();
    });

    afterEach(async () => {
      await app.close();
    });

    async function privateMarket() {
      const organizer = await createOrganizer(prisma);
      const eventId = await readyEvent(prisma, organizer.profile.id, { status: 'announced', slotMode: 'vendor_preference', slotPriceVisibility: 'approved_vendors', ...dates });
      const { slug } = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
      return { eventId, slug, org: await signInAs(app, organizer.user.email) };
    }

    // Browse, the event page, the apply form and the change-of-plans list, in
    // that order: "hidden" when pricesHidden and no price key, "prices" when
    // shown with their keys.
    async function fourEndpoints(browser: Browser, slug: string, applicationId: string) {
      const bodies = [
        (await browser.get('/api/vendor/events')).body.events.find((e: { slug: string }) => e.slug === slug),
        (await browser.get(`/api/events/${slug}`)).body.event,
        (await browser.get(`/api/vendor/events/${slug}/apply`)).body,
        (await browser.get(`/api/vendor/applications/${applicationId}/slots`)).body,
      ];
      return bodies.map((b) => (b?.pricesHidden === true && priceKeys(b).length === 0 ? 'hidden' : b?.pricesHidden === false && priceKeys(b).length > 0 ? 'prices' : 'inconsistent'));
    }

    const decide = async (m: Awaited<ReturnType<typeof privateMarket>>, applicationId: string, action: 'approve' | 'decline') =>
      expect((await m.org.post(`/api/organizer/events/${m.eventId}/applications/${applicationId}/${action}`).send({})).status).toBe(201);

    it('shows a vendor the prices on every endpoint once their application is approved', async () => {
      const m = await privateMarket();
      const vendor = await createVendor(prisma, [preloved]);
      const application = await submittedApplication(prisma, { eventId: m.eventId, vendorProfileId: vendor.profile.id, categoryId: preloved });
      const browser = await signInAs(app, vendor.user.email);

      expect(await fourEndpoints(browser, m.slug, application.id)).toEqual(['hidden', 'hidden', 'hidden', 'hidden']);
      await decide(m, application.id, 'approve');
      expect(await fourEndpoints(browser, m.slug, application.id)).toEqual(['prices', 'prices', 'prices', 'prices']);
    });

    it('treats a rival organizer who also sells like any vendor: prices once approved, none once declined', async () => {
      const m = await privateMarket();
      const rivals = await Promise.all(['Rival Markets', 'Other Rival Markets'].map((displayName) => createOrganizer(prisma, { displayName })));
      const [approved, declined] = await Promise.all(
        rivals.map(async (r) => {
          const profile = await alsoVendor(r.user.id);
          const application = await submittedApplication(prisma, { eventId: m.eventId, vendorProfileId: profile.id, categoryId: preloved });
          return { application, browser: await signInAs(app, r.user.email) };
        }),
      );

      await decide(m, approved.application.id, 'approve');
      await decide(m, declined.application.id, 'decline');

      expect(await fourEndpoints(approved.browser, m.slug, approved.application.id)).toEqual(['prices', 'prices', 'prices', 'prices']);
      expect(await fourEndpoints(declined.browser, m.slug, declined.application.id)).toEqual(['hidden', 'hidden', 'hidden', 'hidden']);
    });
  });

  // A preferred slot is picked with its price in view: on approved_vendors
  // events that is after approval (docs/event-shop/01 §4.3).
  describe('picking a preferred slot', () => {
    beforeEach(async () => {
      await resetDatabase(prisma);
      app = await createTestApp();
    });

    afterEach(async () => {
      await app.close();
    });

    const refusal = "Pick your preferred slot after you're approved, when you can see prices";

    async function market(slotPriceVisibility: 'all_vendors' | 'approved_vendors') {
      const organizer = await createOrganizer(prisma);
      const eventId = await readyEvent(prisma, organizer.profile.id, { status: 'announced', slotMode: 'vendor_preference', slotPriceVisibility, ...dates });
      const { event, slots, clearance } = await eventParts(prisma, eventId);
      const vendor = await createVendor(prisma, [preloved]);
      const browser = await signInAs(app, vendor.user.email);
      const apply = async (preferredSlotIds: string[]) => {
        const file = await readyFile(prisma, vendor.user.id);
        return browser
          .post(`/api/vendor/events/${event.slug}/applications`)
          .send({ categoryIds: [preloved], documents: [{ requirementId: clearance.id, fileIds: [file.id] }], slotsRequested: 1, preferredSlotIds, note: null });
      };
      return { eventId, slots, vendor, browser, apply, org: await signInAs(app, organizer.user.email) };
    }

    it('refuses a preference sent with the application while prices are hidden', async () => {
      const m = await market('approved_vendors');

      const refused = await m.apply([m.slots[0].id]);

      expect(refused.status).toBe(409);
      expect(refused.body.message).toBe(refusal);
      expect(await prisma.application.count({ where: { eventId: m.eventId } })).toBe(0);
      expect((await m.apply([])).status).toBe(201);
    });

    it('takes a preference with the application when every vendor sees prices', async () => {
      const m = await market('all_vendors');

      expect((await m.apply([m.slots[0].id])).status).toBe(201);
    });

    it('lets the vendor pick a preference once approved, not while waiting', async () => {
      const m = await market('approved_vendors');
      const { id } = (await m.apply([])).body;
      const path = `/api/vendor/applications/${id}`;

      expect((await m.browser.get(path)).body.pricesHidden).toBe(true);
      const waiting = await m.browser.put(`${path}/preference`).send({ preferredSlotIds: [m.slots[0].id] });
      expect(waiting.status).toBe(409);
      expect(waiting.body.message).toBe(refusal);

      expect((await m.org.post(`/api/organizer/events/${m.eventId}/applications/${id}/approve`).send({})).status).toBe(201);

      expect((await m.browser.get(path)).body.pricesHidden).toBe(false);
      const picked = await m.browser.put(`${path}/preference`).send({ preferredSlotIds: [m.slots[0].id] });
      expect(picked.status).toBe(200);
      expect(picked.body.preferredSlots).toMatchObject([{ label: 'A-01' }]);
    });

    // Picked before the organizer made prices private: it can still be cleared.
    it('lets a waiting vendor clear an earlier preference', async () => {
      const m = await market('approved_vendors');
      const a = await submittedApplication(prisma, { eventId: m.eventId, vendorProfileId: m.vendor.profile.id, categoryId: preloved, preferredSlotId: m.slots[0].id });

      const cleared = await m.browser.put(`/api/vendor/applications/${a.id}/preference`).send({ preferredSlotIds: [] });

      expect(cleared.status).toBe(200);
      expect(cleared.body.preferredSlots).toEqual([]);
    });
  });

  describe('the setting', () => {
    let fleaMarket: string;

    beforeAll(async () => {
      fleaMarket = (await prisma.eventType.findFirstOrThrow({ where: { slug: 'flea-market' } })).id;
    });

    beforeEach(async () => {
      await resetDatabase(prisma);
      app = await createTestApp();
    });

    afterEach(async () => {
      await app.close();
    });

    const settings = { mode: 'organizer_assigns', defaultPrice: 800, vendorFloorPlanFileId: null, maxSlotsPerVendor: 1 };

    it('starts new events on approved_vendors', async () => {
      const browser = await signInAs(app, (await createOrganizer(prisma)).user.email);

      const { id } = (await browser.post('/api/organizer/events').send({ name: 'Matina Night Flea', eventTypeId: fleaMarket })).body;

      expect((await prisma.event.findUniqueOrThrow({ where: { id } })).slotPriceVisibility).toBe('approved_vendors');
      expect((await browser.get(`/api/organizer/events/${id}`)).body.slots.priceVisibility).toBe('approved_vendors');
    });

    it('saves the setting with the other slot settings, and answers the setup', async () => {
      const browser = await signInAs(app, (await createOrganizer(prisma)).user.email);
      const { id } = (await browser.post('/api/organizer/events').send({ name: 'Matina Night Flea', eventTypeId: fleaMarket })).body;

      const res = await browser.put(`/api/organizer/events/${id}/slot-settings`).send({ ...settings, priceVisibility: 'all_vendors' });

      expect(res.status).toBe(200);
      expect(res.body.slots.priceVisibility).toBe('all_vendors');
      expect((await browser.get(`/api/organizer/events/${id}`)).body.slots.priceVisibility).toBe('all_vendors');
    });

    it('needs the setting, so a stale page cannot reset it', async () => {
      const browser = await signInAs(app, (await createOrganizer(prisma)).user.email);
      const { id } = (await browser.post('/api/organizer/events').send({ name: 'Matina Night Flea', eventTypeId: fleaMarket })).body;

      expect((await browser.put(`/api/organizer/events/${id}/slot-settings`).send(settings)).status).toBe(400);
      expect((await browser.put(`/api/organizer/events/${id}/slot-settings`).send({ ...settings, priceVisibility: 'everyone' })).status).toBe(400);
    });

    it("refuses anyone but the event's organizer", async () => {
      const owner = await createOrganizer(prisma);
      const eventId = await readyEvent(prisma, owner.profile.id, { status: 'open_to_vendors', slotPriceVisibility: 'all_vendors' });
      const vendor = await createVendor(prisma, [preloved]);
      const body = { ...settings, priceVisibility: 'approved_vendors' };

      expect((await (await signInAs(app, (await createOrganizer(prisma)).user.email)).put(`/api/organizer/events/${eventId}/slot-settings`).send(body)).status).toBe(404);
      expect((await (await signInAs(app, vendor.user.email)).put(`/api/organizer/events/${eventId}/slot-settings`).send(body)).status).toBe(403);
      expect((await agent(app).put(`/api/organizer/events/${eventId}/slot-settings`).send(body)).status).toBe(401);
      expect((await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).slotPriceVisibility).toBe('all_vendors');
    });

    // Runs the migration again inside a transaction that is rolled back, on
    // an event that existed before it (01 §2.3).
    it('migrates existing events to all_vendors and defaults new ones to approved_vendors', async () => {
      const { profile } = await createOrganizer(prisma);
      const before = await readyEvent(prisma, profile.id);
      const dir = new URL('../../prisma/migrations/', import.meta.url);
      const name = (await readdir(dir)).find((n) => n.endsWith('_slot_price_visibility'));
      expect(name).toBeDefined();
      const sql = await readFile(new URL(`${name}/migration.sql`, dir), 'utf8');
      const statements = sql
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      const rollback = new Error('rollback');

      await expect(
        prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe('ALTER TABLE "events" DROP COLUMN "slot_price_visibility"');
          await tx.$executeRawUnsafe('DROP TYPE "slot_price_visibility"');
          for (const statement of statements) await tx.$executeRawUnsafe(statement);

          const [existing] = await tx.$queryRawUnsafe<{ v: string }[]>(`SELECT slot_price_visibility::text AS v FROM events WHERE id = '${before}'`);
          expect(existing.v).toBe('all_vendors');
          const [column] = await tx.$queryRawUnsafe<{ d: string }[]>(
            `SELECT column_default AS d FROM information_schema.columns WHERE table_name = 'events' AND column_name = 'slot_price_visibility'`,
          );
          expect(column.d).toBe("'approved_vendors'::slot_price_visibility");
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  });
});
