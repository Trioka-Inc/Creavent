import { execFileSync } from 'node:child_process';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { PgBoss } from 'pg-boss';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

// What a Supabase database has before our migrations run: the Data API's
// roles, which Supabase grants everything in `public` by default, and the
// pg-boss schema, made by the worker as the migrating role.
const SUPABASE_ROLES = `
  CREATE ROLE anon NOLOGIN;
  CREATE ROLE authenticated NOLOGIN;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated;
`;

// Starts one Postgres container per run and applies the migrations to it.
export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgres:17').start();
  const databaseUrl = container.getConnectionUri();

  const psql = await container.exec([
    'psql',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    container.getUsername(),
    '-d',
    container.getDatabase(),
    '-c',
    SUPABASE_ROLES,
  ]);
  if (psql.exitCode !== 0) throw new Error(`Supabase roles: ${psql.output}`);
  const boss = new PgBoss({ connectionString: databaseUrl });
  await boss.start();
  await boss.stop({ graceful: false });

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: `${import.meta.dirname}/../..`,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: 'inherit',
    // pnpm is a .cmd shim on Windows, which Node only starts through a shell.
    shell: process.platform === 'win32',
  });

  project.provide('databaseUrl', databaseUrl);

  return async () => {
    await container.stop();
  };
}
