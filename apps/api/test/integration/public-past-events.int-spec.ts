import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createOrganizer, createVendor } from './factories.js';
import { readyEvent } from './events.js';

// Past events for a landing page with nothing coming up (docs/seo-plan.md,
// PR 2): the latest completed, visible events, of one type or of any.
describe('the past events list', () => {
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

  const past = (query: Record<string, string> = {}) => request(app.getHttpServer()).get('/api/public/past-events').query(query);
  const on = (date: string) => ({ startsAt: new Date(`${date}T09:00:00Z`), endsAt: new Date(`${date}T15:00:00Z`) });

  it('lists completed, visible events of a type, newest first, as listing cards', async () => {
    const organizer = await createOrganizer(prisma, { displayName: 'Sari-Sari Collective' });
    const older = await readyEvent(prisma, organizer.profile.id, { status: 'completed', name: 'Matina Night Flea', ...on('2026-10-03') });
    const newer = await readyEvent(prisma, organizer.profile.id, { status: 'completed', name: 'Ukay Sunday', ...on('2026-11-22') });
    // Not listed: another type, hidden, still to come, canceled, a draft.
    const bazaar = await prisma.eventType.findFirstOrThrow({ where: { slug: 'bazaar' } });
    const fair = await readyEvent(prisma, organizer.profile.id, { status: 'completed', name: 'Handmade Fair', ...on('2026-11-01') });
    await prisma.event.update({ where: { id: fair }, data: { eventTypeId: bazaar.id } });
    await readyEvent(prisma, organizer.profile.id, { status: 'completed', name: 'Hidden Flea', moderationState: 'hidden', ...on('2026-11-10') });
    await readyEvent(prisma, organizer.profile.id, { status: 'announced', name: 'Coming Flea' });
    await readyEvent(prisma, organizer.profile.id, { status: 'canceled', name: 'Canceled Flea', ...on('2026-11-15') });
    await readyEvent(prisma, organizer.profile.id, { name: 'Draft Flea', ...on('2026-11-16') });

    const res = await past({ type: 'flea-market' });

    expect(res.status).toBe(200);
    expect(res.body.events.map((e: { name: string }) => e.name)).toEqual(['Ukay Sunday', 'Matina Night Flea']);
    expect(res.body.events[0]).toMatchObject({ typeSlug: 'flea-market', startDate: '2026-11-22', venueName: 'Lantaw Covered Court', city: 'Davao City', organizer: { displayName: 'Sari-Sari Collective' } });
    expect(res.body.tags).toEqual(expect.arrayContaining(['listing', `event:${older}`, `event:${newer}`]));
  });

  it('lists every type with no type asked for, and a pop-up under its host', async () => {
    const organizer = await createOrganizer(prisma);
    const host = await createVendor(prisma);
    const popUp = await prisma.eventType.findFirstOrThrow({ where: { slug: 'pop-up' } });
    await readyEvent(prisma, organizer.profile.id, { status: 'completed', name: 'Matina Night Flea', ...on('2026-10-03') });
    const id = await readyEvent(prisma, organizer.profile.id, { status: 'completed', name: 'Plantita Pop-up', applicationsOpen: false, ...on('2026-11-01') });
    await prisma.event.update({ where: { id }, data: { organizerProfileId: null, hostVendorProfileId: host.profile.id, eventTypeId: popUp.id } });

    expect((await past()).body.events.map((e: { name: string }) => e.name)).toEqual(['Plantita Pop-up', 'Matina Night Flea']);
    expect((await past({ type: 'pop-up' })).body.events).toMatchObject([{ name: 'Plantita Pop-up', isPopup: true, organizer: { displayName: host.profile.shopName } }]);
  });

  it('keeps to the six latest', async () => {
    const organizer = await createOrganizer(prisma);
    for (let d = 1; d <= 8; d++) await readyEvent(prisma, organizer.profile.id, { status: 'completed', name: `Flea ${d}`, ...on(`2026-11-0${d}`) });

    const res = await past({ type: 'flea-market' });

    expect(res.body.events.map((e: { name: string }) => e.name)).toEqual(['Flea 8', 'Flea 7', 'Flea 6', 'Flea 5', 'Flea 4', 'Flea 3']);
  });
});
