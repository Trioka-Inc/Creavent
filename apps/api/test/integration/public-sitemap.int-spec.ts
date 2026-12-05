import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createOrganizer, createVendor } from './factories.js';
import { readyEvent } from './events.js';

// The sitemap's list of public pages (docs/seo-plan.md, PR 1): only what a
// visitor can open, with the date each last changed.
describe('the sitemap list', () => {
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

  const sitemap = () => request(app.getHttpServer()).get('/api/public/sitemap');
  const slugOf = async (id: string) => (await prisma.event.findUniqueOrThrow({ where: { id } })).slug;

  it('lists announced, completed, and announced-then-canceled events, with when each changed', async () => {
    const organizer = await createOrganizer(prisma);
    const announced = await readyEvent(prisma, organizer.profile.id, { status: 'announced' });
    const completed = await readyEvent(prisma, organizer.profile.id, { status: 'completed' });
    const canceled = await readyEvent(prisma, organizer.profile.id, { status: 'announced' });
    await prisma.event.update({ where: { id: canceled }, data: { status: 'canceled', canceledAt: new Date() } });
    // Not public: a draft, one open to vendors only, a hidden one, and one canceled before it was announced.
    await readyEvent(prisma, organizer.profile.id, {});
    await readyEvent(prisma, organizer.profile.id, { status: 'open_to_vendors' });
    await readyEvent(prisma, organizer.profile.id, { status: 'announced', moderationState: 'hidden' });
    await readyEvent(prisma, organizer.profile.id, { status: 'canceled' });
    const changed = new Date('2026-11-20T03:00:00Z');
    await prisma.$executeRaw`UPDATE events SET updated_at = ${changed} WHERE id = ${announced}::uuid`;

    const res = await sitemap();

    expect(res.status).toBe(200);
    expect(res.body.events.map((e: { slug: string }) => e.slug).sort()).toEqual([await slugOf(announced), await slugOf(completed), await slugOf(canceled)].sort());
    expect(res.body.events).toContainEqual({ slug: await slugOf(announced), updatedAt: changed.toISOString() });
  });

  it('lists a pop-up like any other event', async () => {
    const organizer = await createOrganizer(prisma);
    const host = await createVendor(prisma);
    const id = await readyEvent(prisma, organizer.profile.id, { status: 'announced', applicationsOpen: false });
    await prisma.event.update({ where: { id }, data: { organizerProfileId: null, hostVendorProfileId: host.profile.id } });

    const res = await sitemap();

    expect(res.body.events.map((e: { slug: string }) => e.slug)).toEqual([await slugOf(id)]);
  });

  it('lists organizer and vendor pages, leaving out suspended, deleted, and unfinished ones', async () => {
    const organizer = await createOrganizer(prisma);
    const vendor = await createVendor(prisma);
    const suspendedOrganizer = await createOrganizer(prisma, { suspendedAt: new Date() });
    const deletedVendor = await createVendor(prisma);
    await prisma.user.update({ where: { id: deletedVendor.user.id }, data: { deletedAt: new Date() } });
    const suspendedVendor = await createVendor(prisma);
    await prisma.userRole.update({ where: { userId_role: { userId: suspendedVendor.user.id, role: 'vendor' } }, data: { suspendedAt: new Date() } });
    // A page with no address yet can't be opened.
    const noSlug = await createVendor(prisma);
    await prisma.vendorProfile.update({ where: { id: noSlug.profile.id }, data: { slug: null } });

    const res = await sitemap();

    expect(res.body.organizers).toEqual([{ slug: organizer.profile.slug, updatedAt: organizer.profile.updatedAt.toISOString() }]);
    expect(res.body.vendors).toEqual([{ slug: vendor.profile.slug, updatedAt: vendor.profile.updatedAt.toISOString() }]);
    expect(JSON.stringify(res.body)).not.toContain(suspendedOrganizer.profile.slug);
  });
});
