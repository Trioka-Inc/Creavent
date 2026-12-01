import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { agent, createTestApp, signInAs } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';
import { createUser } from './factories.js';

// The answer shape of https://docs.locationiq.com/reference/autocomplete-api.
const roxas = {
  place_id: '1',
  lat: '7.0734',
  lon: '125.6125',
  display_name: 'Roxas Avenue, Poblacion District, Davao City, Davao Region, 8000, Philippines',
  display_place: 'Roxas Avenue',
  display_address: 'Poblacion District, Davao City, Davao Region, 8000, Philippines',
};

// Place search for the map pin, proxied to LocationIQ so its key stays on the
// server (docs/architecture.md §8.1).
describe('GET /api/me/addresses/search', () => {
  let prisma: PrismaClient;
  let app: INestApplication<App>;
  let fetch: ReturnType<typeof vi.fn>;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    vi.stubEnv('LOCATIONIQ_KEY', 'pk.test');
    // A new Response each call: a body can be read once.
    fetch = vi.fn().mockImplementation(async () => Response.json([roxas]));
    vi.stubGlobal('fetch', fetch);
    app = await createTestApp();
  });

  afterEach(async () => {
    await app.close();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function signedIn() {
    const user = await createUser(prisma);
    return signInAs(app, user.email);
  }

  it('asks LocationIQ for places inside the delivery cities only (Davao City), and answers places with their pin', async () => {
    const browser = await signedIn();

    const res = await browser.get('/api/me/addresses/search').query({ q: 'roxas ave' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ available: true, results: [{ label: 'Roxas Avenue, Poblacion District, Davao City, Davao Region, 8000, Philippines', latitude: 7.0734, longitude: 125.6125 }] });
    const url = new URL(fetch.mock.calls[0]![0] as string);
    expect(url.origin + url.pathname).toBe('https://api.locationiq.com/v1/autocomplete');
    // The box around Davao City's barangays (apps/api/data/barangays.geojson), and nothing outside it.
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ key: 'pk.test', q: 'roxas ave', countrycodes: 'ph', viewbox: '125.223472,6.960937,125.681018,7.565447', bounded: '1', limit: '5' });
  });

  it('says whether search is set up, without asking LocationIQ for a short query', async () => {
    const browser = await signedIn();

    expect((await browser.get('/api/me/addresses/search')).body).toEqual({ available: true, results: [] });
    expect((await browser.get('/api/me/addresses/search').query({ q: 'ro' })).body).toEqual({ available: true, results: [] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('is not available without LOCATIONIQ_KEY, and never calls out', async () => {
    vi.stubEnv('LOCATIONIQ_KEY', '');
    const browser = await signedIn();

    const res = await browser.get('/api/me/addresses/search').query({ q: 'roxas ave' });

    expect(res.body).toEqual({ available: false, results: [] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('answers no places when LocationIQ finds none (its 404)', async () => {
    fetch.mockResolvedValue(Response.json({ error: 'Unable to geocode' }, { status: 404 }));
    const browser = await signedIn();

    const res = await browser.get('/api/me/addresses/search').query({ q: 'zzzz' });

    expect(res.body).toEqual({ available: true, results: [] });
  });

  it('answers 503 when LocationIQ is over its limit or down', async () => {
    fetch.mockResolvedValue(Response.json({ error: 'Rate Limited Second' }, { status: 429 }));
    const browser = await signedIn();

    const res = await browser.get('/api/me/addresses/search').query({ q: 'roxas ave' });

    expect(res.status).toBe(503);
    expect(res.body.message).toBe("Search isn't working right now");
  });

  it('answers 503 when LocationIQ answers something that is not a list of places', async () => {
    fetch.mockImplementation(async () => new Response('<html>', { status: 200 }));
    const browser = await signedIn();

    expect((await browser.get('/api/me/addresses/search').query({ q: 'roxas ave' })).status).toBe(503);
  });

  it('needs a signed-in user', async () => {
    const res = await agent(app).get('/api/me/addresses/search').query({ q: 'roxas ave' });

    expect(res.status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('lets a user search again half a second after going over the limit', async () => {
    const browser = await signedIn();
    for (let i = 0; i < 3; i += 1) await browser.get('/api/me/addresses/search').query({ q: `roxas ${i}` });

    await new Promise((r) => setTimeout(r, 600));

    expect((await browser.get('/api/me/addresses/search').query({ q: 'roxas ave' })).status).toBe(200);
  });

  it('allows each user 2 searches a second, under LocationIQ free limit', async () => {
    const browser = await signedIn();
    const other = await signedIn();

    const answers = [];
    for (let i = 0; i < 3; i += 1) answers.push((await browser.get('/api/me/addresses/search').query({ q: `roxas ${i}` })).status);

    expect(answers).toEqual([200, 200, 429]);
    expect((await other.get('/api/me/addresses/search').query({ q: 'roxas ave' })).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
