import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createTestPrisma, resetDatabase } from './db.js';

describe('integration database', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('runs on PostgreSQL 17', async () => {
    const [row] = await prisma.$queryRaw<
      { server_version: string }[]
    >`SHOW server_version`;

    expect(row.server_version).toMatch(/^17\./);
  });

  // Supabase's Data API reads and writes public as anon and authenticated, which RLS with no policies
  // shuts out. A new table without it fails here (docs/deploy-free.md §4).
  it('has row level security on every table in public, after the migrations', async () => {
    const off = await prisma.$queryRaw<{ relname: string }[]>`
      SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity
      ORDER BY c.relname
    `;

    expect(off).toEqual([]);
  });

  it('resets data between tests', async () => {
    await prisma.$executeRaw`CREATE TABLE reset_check (id int PRIMARY KEY)`;
    try {
      await prisma.$executeRaw`INSERT INTO reset_check VALUES (1), (2)`;

      await resetDatabase(prisma);

      const [row] = await prisma.$queryRaw<
        { count: bigint }[]
      >`SELECT count(*) FROM reset_check`;
      expect(row.count).toBe(0n);
    } finally {
      await prisma.$executeRaw`DROP TABLE reset_check`;
    }
  });
});
