import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestApp, ORIGIN } from './app.js';
import { createTestPrisma, resetDatabase } from './db.js';

// Behind Vercel, then Render's proxy, every request ends with Vercel's address.
// TRUSTED_PROXY_HOPS=1 skips it, so sign-in limits count each visitor
// (architecture §4.1, docs/deploy-free.md).
describe('the client address behind a public proxy', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  // Better Auth keeps its rate limits in memory beyond one app, so each test
  // uses its own addresses.
  async function signInsFrom(hops: string, proxy: string, clients: [string, string]) {
    vi.stubEnv('TRUSTED_PROXY_HOPS', hops);
    const app = await createTestApp();
    let n = 0;
    const tryFrom = async (client: string) =>
      (
        await request(app.getHttpServer())
          .post('/api/auth/sign-in/email')
          .set('Origin', ORIGIN)
          .set('X-Forwarded-For', `${client}, ${proxy}`)
          .send({ email: `nobody${(n += 1)}@example.com`, password: 'not-the-password' })
      ).status;
    const first = [];
    for (let i = 0; i < 6; i += 1) first.push(await tryFrom(clients[0]));
    const other = await tryFrom(clients[1]);
    await app.close();
    return { first, other };
  }

  it('gives each visitor its own sign-in limit with TRUSTED_PROXY_HOPS=1', async () => {
    expect(await signInsFrom('1', '76.76.21.9', ['203.0.113.10', '203.0.113.11'])).toEqual({ first: [401, 401, 401, 401, 401, 429], other: 401 });
  });

  it('counts the proxy as the client without it, as before', async () => {
    expect(await signInsFrom('', '76.76.21.10', ['203.0.113.20', '203.0.113.21'])).toEqual({ first: [401, 401, 401, 401, 401, 429], other: 429 });
  });
});
