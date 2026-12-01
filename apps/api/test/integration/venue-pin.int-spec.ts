import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { PublicRefreshService } from '../../src/public/public-refresh.service.js';
import { agent, createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createOrganizer, createVendor } from './factories.js';
import { readyEvent } from './events.js';

// The venue pin on the Details tab (docs/event-shop/00-overview.md §4): the
// organizer confirms it, and the barangay and Plus Code come from it.
describe('venue pin', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let refresh: ReturnType<typeof vi.spyOn>;

  const pin = { latitude: 7.07, longitude: 125.61, landmark: "Beside the covered court's main gate", pinConfirmed: true };

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    app = await createTestApp();
    refresh = vi.spyOn(app.get(PublicRefreshService), 'refresh').mockResolvedValue();
  });

  afterEach(async () => {
    await app.close();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function setup(status: 'draft' | 'announced' | 'canceled' = 'draft') {
    const organizer = await createOrganizer(prisma);
    const eventId = await readyEvent(prisma, organizer.profile.id, { status });
    return { eventId, browser: await signInAs(app, organizer.user.email) };
  }

  it('saves the pin with its landmark, barangay, PSGC code and Plus Code, and shows it on the setup', async () => {
    const { eventId, browser } = await setup();

    const res = await browser.put(`/api/organizer/events/${eventId}/venue-pin`).send(pin);

    expect(res.status).toBe(200);
    expect(res.body.details.venuePin).toEqual({
      latitude: 7.07,
      longitude: 125.61,
      landmark: "Beside the covered court's main gate",
      barangay: 'Barangay 4-A',
      plusCode: '6QV73JC6+22',
    });
    const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
    expect(event).toMatchObject({ barangay: 'Barangay 4-A', barangayPsgcCode: '1130700137', plusCode: '6QV73JC6+22' });
    expect(event.latitude?.toString()).toBe('7.07');
    expect((await browser.get(`/api/organizer/events/${eventId}`)).body.details.venuePin.barangay).toBe('Barangay 4-A');
    expect(refresh).toHaveBeenLastCalledWith([`event:${eventId}`]);
  });

  it('starts with no pin, and can move it on an announced event', async () => {
    const { eventId, browser } = await setup('announced');
    expect((await browser.get(`/api/organizer/events/${eventId}`)).body.details.venuePin).toBeNull();

    await browser.put(`/api/organizer/events/${eventId}/venue-pin`).send(pin);
    const res = await browser.put(`/api/organizer/events/${eventId}/venue-pin`).send({ ...pin, latitude: 7.11, longitude: 125.62, landmark: '' });

    expect(res.status).toBe(200);
    expect(res.body.details.venuePin).toMatchObject({ latitude: 7.11, longitude: 125.62, landmark: null, barangay: 'Buhangin' });
  });

  it('refuses a pin outside Davao City, or one not confirmed, and keeps the old one', async () => {
    const { eventId, browser } = await setup();
    await browser.put(`/api/organizer/events/${eventId}/venue-pin`).send(pin);

    const outside = await browser.put(`/api/organizer/events/${eventId}/venue-pin`).send({ ...pin, latitude: 7.08, longitude: 125.72 });
    const unconfirmed = await browser.put(`/api/organizer/events/${eventId}/venue-pin`).send({ ...pin, pinConfirmed: false });

    expect(outside.status).toBe(400);
    expect(outside.body.message).toBe('Put the pin inside Davao City');
    expect(unconfirmed.status).toBe(400);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).barangay).toBe('Barangay 4-A');
  });

  it("is the event's organizer's alone", async () => {
    const { eventId } = await setup();
    const rival = await createOrganizer(prisma);
    const vendor = await createVendor(prisma);

    expect((await agent(app).put(`/api/organizer/events/${eventId}/venue-pin`).send(pin)).status).toBe(401);
    expect((await (await signInAs(app, rival.user.email)).put(`/api/organizer/events/${eventId}/venue-pin`).send(pin)).status).toBe(404);
    expect((await (await signInAs(app, vendor.user.email)).put(`/api/organizer/events/${eventId}/venue-pin`).send(pin)).status).toBe(403);
    expect((await prisma.event.findUniqueOrThrow({ where: { id: eventId } })).latitude).toBeNull();
  });

  it('refuses a canceled event', async () => {
    const { eventId, browser } = await setup('canceled');

    expect((await browser.put(`/api/organizer/events/${eventId}/venue-pin`).send(pin)).status).toBe(409);
  });
});
