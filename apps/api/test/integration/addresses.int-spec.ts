import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { agent, createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createAddress, createUser } from './factories.js';

// Consumer delivery addresses (docs/event-shop/01-data-and-api.md §5.3, 02 P4).
describe('delivery addresses', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;

  // Matina Crossing, Davao City. The barangay and Plus Code come from the lookup.
  const home = {
    label: 'Home',
    recipientName: 'Rina Villanueva',
    phone: '0900 000 0002',
    addressLine: '12 Example St',
    landmark: 'Beside the green gate, near Purok 5 chapel',
    latitude: 7.06,
    longitude: 125.59,
    pinSource: 'drag',
    pinConfirmed: true,
    notes: 'Call when you are at the gate',
  };
  // A pin on Samal, across the water from Davao City.
  const samal = { latitude: 7.08, longitude: 125.72 };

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

  async function signedIn() {
    const user = await createUser(prisma, { fullName: 'Rina Villanueva' });
    return { user, browser: await signInAs(app, user.email) };
  }

  it('needs a session for every address route', async () => {
    const browser = agent(app);
    const id = crypto.randomUUID();
    const calls = [
      browser.get('/api/me/addresses'),
      browser.post('/api/me/addresses/locate').send({ latitude: 7.06, longitude: 125.59 }),
      browser.post('/api/me/addresses').send(home),
      browser.put(`/api/me/addresses/${id}`).send(home),
      browser.post(`/api/me/addresses/${id}/default`).send({}),
      browser.delete(`/api/me/addresses/${id}`),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(401);
  });

  describe('locate', () => {
    it("answers a Davao City pin's barangay, PSGC code, city and Plus Code, and stores nothing", async () => {
      const { browser } = await signedIn();

      const res = await browser.post('/api/me/addresses/locate').send({ latitude: 7.06, longitude: 125.59 });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ barangay: 'Matina Crossing', barangayPsgcCode: '1130700075', city: 'Davao City', plusCode: '6QV73H6R+22' });
      expect(await prisma.deliveryAddress.count()).toBe(0);
    });

    it('refuses a pin outside Davao City', async () => {
      const { browser } = await signedIn();

      const res = await browser.post('/api/me/addresses/locate').send(samal);

      expect(res.status).toBe(400);
      expect(res.body.message).toBe('We deliver in Davao City only for now');
    });

    it('refuses coordinates out of range', async () => {
      const { browser } = await signedIn();

      expect((await browser.post('/api/me/addresses/locate').send({ latitude: 91, longitude: 125.59 })).status).toBe(400);
      expect((await browser.post('/api/me/addresses/locate').send({ latitude: 7.06, longitude: -181 })).status).toBe(400);
    });
  });

  describe('saving', () => {
    it('stores the barangay, PSGC code, city and Plus Code from the pin, never from the request', async () => {
      const { user, browser } = await signedIn();

      const res = await browser
        .post('/api/me/addresses')
        .send({ ...home, barangay: 'Somewhere else', barangayPsgcCode: '0000000000', city: 'Manila', plusCode: 'XXXX' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        label: 'Home',
        recipientName: 'Rina Villanueva',
        phone: '+639000000002',
        addressLine: '12 Example St',
        landmark: 'Beside the green gate, near Purok 5 chapel',
        barangay: 'Matina Crossing',
        barangayPsgcCode: '1130700075',
        city: 'Davao City',
        latitude: 7.06,
        longitude: 125.59,
        plusCode: '6QV73H6R+22',
        pinSource: 'drag',
        gpsAccuracyM: null,
        googlePlaceId: null,
        notes: 'Call when you are at the gate',
        isDefault: true,
      });
      const row = await prisma.deliveryAddress.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.userId).toBe(user.id);
      expect(row.pinConfirmedAt).toBeInstanceOf(Date);
    });

    it('keeps the pin to 6 decimals and a GPS accuracy rounded up, for a GPS pin', async () => {
      const { browser } = await signedIn();

      const res = await browser
        .post('/api/me/addresses')
        .send({ ...home, latitude: 7.0612345678, longitude: 125.5912345678, pinSource: 'gps', gpsAccuracyM: 12.2 });

      expect(res.status).toBe(201);
      const row = await prisma.deliveryAddress.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(row.latitude?.toString()).toBe('7.061235');
      expect(row.longitude?.toString()).toBe('125.591235');
      expect(row.gpsAccuracyM).toBe(13);
    });

    it('keeps the place picked in search', async () => {
      const { browser } = await signedIn();

      const res = await browser.post('/api/me/addresses').send({ ...home, pinSource: 'search', googlePlaceId: 'ChIJexamplePlaceId' });

      expect(res.body).toMatchObject({ pinSource: 'search', googlePlaceId: 'ChIJexamplePlaceId' });
    });

    it.each([
      ['no landmark', { landmark: '' }],
      ['an unconfirmed pin', { pinConfirmed: false }],
      ['no pin confirmation at all', { pinConfirmed: undefined }],
      ['a GPS accuracy on a dragged pin', { gpsAccuracyM: 10 }],
      ['a GPS accuracy on a search pin', { pinSource: 'search', gpsAccuracyM: 10 }],
      ['a phone number that is not a Philippine mobile', { phone: '02 8123 4567' }],
      ['no recipient', { recipientName: ' ' }],
      ['no house and street', { addressLine: '' }],
      ['a landmark over 120 characters', { landmark: 'x'.repeat(121) }],
      ['notes over 300 characters', { notes: 'x'.repeat(301) }],
      ['a label over 30 characters', { label: 'x'.repeat(31) }],
      ['a recipient name over 100 characters', { recipientName: 'x'.repeat(101) }],
      ['a house and street over 200 characters', { addressLine: 'x'.repeat(201) }],
      ['a GPS accuracy too large to be real', { pinSource: 'gps', gpsAccuracyM: 1e12 }],
      ['no pin', { latitude: undefined }],
    ])('refuses %s', async (_case, change) => {
      const { browser } = await signedIn();

      const res = await browser.post('/api/me/addresses').send({ ...home, ...change });

      expect(res.status).toBe(400);
      expect(await prisma.deliveryAddress.count()).toBe(0);
    });

    it('refuses a pin outside Davao City', async () => {
      const { browser } = await signedIn();

      const res = await browser.post('/api/me/addresses').send({ ...home, ...samal });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe('We deliver in Davao City only for now');
    });

    it('refuses an eleventh address, not counting deleted ones', async () => {
      const { user, browser } = await signedIn();
      for (let i = 0; i < 10; i++) await createAddress(prisma, user.id, { isDefault: i === 0 });
      await createAddress(prisma, user.id, { deletedAt: new Date() });

      const res = await browser.post('/api/me/addresses').send(home);

      expect(res.status).toBe(409);
      expect(res.body.message).toBe('You can keep up to 10 addresses. Delete one first.');
    });

    it('edits an address and works the barangay out again from the new pin', async () => {
      const { user, browser } = await signedIn();
      const address = await createAddress(prisma, user.id, { isDefault: true });

      const res = await browser.put(`/api/me/addresses/${address.id}`).send({ ...home, label: 'Office', latitude: 7.11, longitude: 125.62 });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: address.id, label: 'Office', barangay: 'Buhangin', barangayPsgcCode: '1130700021', isDefault: true });
    });
  });

  describe('listing and the default', () => {
    it("lists only the caller's live addresses, the default first, then the newest", async () => {
      const { user, browser } = await signedIn();
      const other = await createUser(prisma);
      const first = await createAddress(prisma, user.id, { isDefault: true, createdAt: new Date('2026-11-01') });
      const newer = await createAddress(prisma, user.id, { createdAt: new Date('2026-11-03') });
      const older = await createAddress(prisma, user.id, { createdAt: new Date('2026-11-02') });
      await createAddress(prisma, user.id, { deletedAt: new Date() });
      await createAddress(prisma, other.id, { isDefault: true });

      const res = await browser.get('/api/me/addresses');

      expect(res.status).toBe(200);
      expect(res.body.addresses.map((a: { id: string }) => a.id)).toEqual([first.id, newer.id, older.id]);
    });

    it('makes the first address the default, and later ones not', async () => {
      const { browser } = await signedIn();

      const first = await browser.post('/api/me/addresses').send(home);
      const second = await browser.post('/api/me/addresses').send({ ...home, label: 'Office' });

      expect(first.body.isDefault).toBe(true);
      expect(second.body.isDefault).toBe(false);
    });

    it('moves the default to another address', async () => {
      const { user, browser } = await signedIn();
      const homeRow = await createAddress(prisma, user.id, { isDefault: true });
      const office = await createAddress(prisma, user.id);

      const res = await browser.post(`/api/me/addresses/${office.id}/default`).send({});

      expect(res.status).toBe(200);
      expect(res.body.addresses.map((a: { id: string; isDefault: boolean }) => [a.id, a.isDefault])).toEqual([
        [office.id, true],
        [homeRow.id, false],
      ]);
    });
  });

  describe('deleting', () => {
    it('keeps the row, clears every personal field at once, and moves the default to the newest left', async () => {
      const { user, browser } = await signedIn();
      const homeRow = await createAddress(prisma, user.id, { isDefault: true, createdAt: new Date('2026-11-01') });
      const office = await createAddress(prisma, user.id, { createdAt: new Date('2026-11-03') });
      await createAddress(prisma, user.id, { createdAt: new Date('2026-11-02') });

      const res = await browser.delete(`/api/me/addresses/${homeRow.id}`);

      expect(res.status).toBe(204);
      const row = await prisma.deliveryAddress.findUniqueOrThrow({ where: { id: homeRow.id } });
      expect(row.deletedAt).toBeInstanceOf(Date);
      expect(row).toMatchObject({
        label: null,
        recipientName: null,
        phone: null,
        addressLine: null,
        landmark: null,
        barangay: null,
        barangayPsgcCode: null,
        city: null,
        latitude: null,
        longitude: null,
        plusCode: null,
        gpsAccuracyM: null,
        googlePlaceId: null,
        notes: null,
        isDefault: false,
      });
      const list = await browser.get('/api/me/addresses');
      expect(list.body.addresses[0]).toMatchObject({ id: office.id, isDefault: true });
      expect(list.body.addresses).toHaveLength(2);
    });

    it('leaves no default when the last address goes', async () => {
      const { user, browser } = await signedIn();
      const only = await createAddress(prisma, user.id, { isDefault: true });

      await browser.delete(`/api/me/addresses/${only.id}`);

      expect((await browser.get('/api/me/addresses')).body.addresses).toEqual([]);
    });

    it('answers an edit that races a delete with Not found, never a server error', async () => {
      const { user, browser } = await signedIn();
      for (let i = 0; i < 5; i++) {
        const address = await createAddress(prisma, user.id);
        const [edit, remove] = await Promise.all([
          browser.put(`/api/me/addresses/${address.id}`).send(home),
          browser.delete(`/api/me/addresses/${address.id}`),
        ]);
        expect([200, 404]).toContain(edit.status);
        expect(remove.status).toBe(204);
      }
    });

    it('treats a deleted address as gone', async () => {
      const { user, browser } = await signedIn();
      const gone = await createAddress(prisma, user.id, { deletedAt: new Date() });

      expect((await browser.delete(`/api/me/addresses/${gone.id}`)).status).toBe(404);
      expect((await browser.put(`/api/me/addresses/${gone.id}`).send(home)).status).toBe(404);
      expect((await browser.post(`/api/me/addresses/${gone.id}/default`).send({})).status).toBe(404);
    });
  });

  it("answers Not found for someone else's address, and changes nothing", async () => {
    const owner = await createUser(prisma);
    const address = await createAddress(prisma, owner.id, { isDefault: true });
    const { browser } = await signedIn();

    expect((await browser.put(`/api/me/addresses/${address.id}`).send(home)).status).toBe(404);
    expect((await browser.post(`/api/me/addresses/${address.id}/default`).send({})).status).toBe(404);
    expect((await browser.delete(`/api/me/addresses/${address.id}`)).status).toBe(404);
    expect(await prisma.deliveryAddress.findUniqueOrThrow({ where: { id: address.id } })).toMatchObject({ deletedAt: null, isDefault: true });
  });

  describe('database rules', () => {
    it('allows one default per user among live addresses', async () => {
      const user = await createUser(prisma);
      await createAddress(prisma, user.id, { isDefault: true });

      await expect(createAddress(prisma, user.id, { isDefault: true })).rejects.toThrow(/delivery_addresses_one_default_key|Unique constraint/);
    });

    it('refuses a GPS accuracy on a pin that is not from GPS', async () => {
      const user = await createUser(prisma);

      await expect(createAddress(prisma, user.id, { pinSource: 'drag', gpsAccuracyM: 10 })).rejects.toThrow(/delivery_addresses_gps_accuracy_check/);
    });

    it('refuses coordinates out of range', async () => {
      const user = await createUser(prisma);

      await expect(createAddress(prisma, user.id, { latitude: 91 })).rejects.toThrow(/delivery_addresses_coordinates_check|numeric field overflow/);
    });

    it('refuses a live address missing a field an order needs, and a deleted one that keeps personal data', async () => {
      const user = await createUser(prisma);

      await expect(createAddress(prisma, user.id, { landmark: null })).rejects.toThrow(/delivery_addresses_personal_fields_check/);
      await expect(createAddress(prisma, user.id, { deletedAt: new Date(), clear: false })).rejects.toThrow(/delivery_addresses_personal_fields_check/);
      await expect(createAddress(prisma, user.id, { deletedAt: new Date(), isDefault: true })).rejects.toThrow(/delivery_addresses_personal_fields_check|one_default/);
    });
  });
});
