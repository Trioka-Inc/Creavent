import { PrismaPg } from '@prisma/adapter-pg';
import { PgBoss } from 'pg-boss';
import { inject } from 'vitest';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestPrisma } from './db.js';

// Supabase's Data API reaches `public` as anon and authenticated; the API and
// worker connect as creavent_api, which can change rows but not the schema
// (docs/deployment.md, database roles).
describe('database security', () => {
  let admin: PrismaClient;

  beforeAll(() => {
    admin = createTestPrisma();
  });

  afterAll(async () => {
    await admin.$disconnect();
  });

  it('has row level security on every table in public', async () => {
    const tables = await admin.$queryRaw<{ tablename: string }[]>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity`;

    expect(tables.map((t) => t.tablename)).toEqual([]);
  });

  it('gives the Data API roles nothing in public, now or for tables made later', async () => {
    await admin.$executeRawUnsafe(
      'CREATE TABLE later_table (id int PRIMARY KEY)',
    );
    try {
      const grants = await admin.$queryRaw<{ object: string; role: string }[]>`
        SELECT c.relname AS object, r.rolname AS role
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        CROSS JOIN LATERAL aclexplode(c.relacl) a
        JOIN pg_roles r ON r.oid = a.grantee
        WHERE n.nspname = 'public' AND r.rolname IN ('anon', 'authenticated')
        UNION ALL
        SELECT p.proname, r.rolname
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        CROSS JOIN LATERAL aclexplode(p.proacl) a
        JOIN pg_roles r ON r.oid = a.grantee
        WHERE n.nspname = 'public' AND r.rolname IN ('anon', 'authenticated')`;

      expect(grants).toEqual([]);
    } finally {
      await admin.$executeRawUnsafe('DROP TABLE later_table');
    }
  });

  describe('the API role', () => {
    let api: PrismaClient;
    let apiUrl: string;

    beforeAll(async () => {
      // The role has no password in migrations; each environment sets one by hand.
      await admin.$executeRawUnsafe(
        `ALTER ROLE creavent_api LOGIN PASSWORD 'test-only'`,
      );
      const url = new URL(inject('databaseUrl'));
      url.username = 'creavent_api';
      url.password = 'test-only';
      apiUrl = url.toString();
      api = new PrismaClient({
        adapter: new PrismaPg({ connectionString: apiUrl }),
      });
    });

    afterAll(async () => {
      await api?.$disconnect();
    });

    it('lets the API role read and change rows despite row level security', async () => {
      const created = await api.verification.create({
        data: {
          identifier: 'rls-check',
          value: 'v',
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      await api.verification.update({
        where: { id: created.id },
        data: { value: 'w' },
      });

      expect(
        await api.verification.findUnique({ where: { id: created.id } }),
      ).toMatchObject({ value: 'w' });

      await api.verification.delete({ where: { id: created.id } });
    });

    it.each([
      ['create a table', 'CREATE TABLE api_made (id int)'],
      ['alter a table', 'ALTER TABLE verifications ADD COLUMN extra text'],
      ['drop a table', 'DROP TABLE verifications'],
      ['empty a table', 'TRUNCATE verifications'],
      ['change migration history', `DELETE FROM _prisma_migrations`],
    ])(
      'stops the API role from changing the schema: %s',
      async (_name, sql) => {
        await expect(api.$executeRawUnsafe(sql)).rejects.toThrow(
          /permission denied|must be owner/,
        );
      },
    );

    // Until DATABASE_URL moves to creavent_api, the worker still runs as the
    // migrating role, and pg-boss may add a table then.
    it('can use pg-boss tables the migrating role makes later', async () => {
      await admin.$executeRawUnsafe(
        'CREATE TABLE pgboss.later_queue (id int PRIMARY KEY)',
      );
      try {
        await api.$executeRawUnsafe(
          'INSERT INTO pgboss.later_queue VALUES (1)',
        );
        await api.$executeRawUnsafe('DELETE FROM pgboss.later_queue');
      } finally {
        await admin.$executeRawUnsafe('DROP TABLE pgboss.later_queue');
      }
    });

    it('runs pg-boss as the API role', async () => {
      const boss = new PgBoss({ connectionString: apiUrl });
      await boss.start();
      try {
        await boss.createQueue('rls-check');
        await boss.send('rls-check', { ok: true });

        const [job] = await boss.fetch<{ ok: boolean }>('rls-check');
        expect(job.data).toEqual({ ok: true });
      } finally {
        await boss.deleteQueue('rls-check');
        await boss.stop({ graceful: false });
      }
    });
  });
});
