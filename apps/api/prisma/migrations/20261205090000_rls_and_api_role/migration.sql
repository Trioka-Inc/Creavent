-- Database security (docs/deployment.md, database roles).
--
-- 1. Row level security on every table in public, with no policies: Supabase's
--    Data API (roles anon and authenticated) sees no rows even if it is turned
--    on. Every new table enables it in its own migration; a test checks.
-- 2. The Data API roles lose every privilege granted to them in public, now
--    and for tables made later. They exist only on Supabase, so local and CI
--    skip this. (Functions keep Postgres's default EXECUTE for everyone: here
--    only citext's.)
-- 3. creavent_api, the role the API and worker connect as: rows only in
--    public, read-only migration history, and the owner of the pg-boss schema.
--    It bypasses row level security, as the server does all access checks.
--    Its password is set by hand in each environment, never here.

DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
  END LOOP;
END $$;

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', r);
      EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I', r);
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'creavent_api') THEN
    CREATE ROLE creavent_api NOLOGIN BYPASSRLS;
  END IF;
  -- The migrating role must be a member to hand the pg-boss schema over.
  EXECUTE format('GRANT creavent_api TO %I', current_user);
END $$;

GRANT USAGE ON SCHEMA public TO creavent_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO creavent_api;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO creavent_api;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO creavent_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO creavent_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO creavent_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO creavent_api;
-- Read for the nightly backup; only migrations write it.
REVOKE INSERT, UPDATE, DELETE ON public._prisma_migrations FROM creavent_api;

-- pg-boss makes and upgrades its own tables when the worker starts, so
-- creavent_api owns that schema and everything in it.
DO $$
DECLARE o record;
BEGIN
  CREATE SCHEMA IF NOT EXISTS pgboss;
  ALTER SCHEMA pgboss OWNER TO creavent_api;
  -- Tables and views; their indexes and owned sequences follow.
  FOR o IN
    SELECT c.relname, c.relkind FROM pg_class c
    WHERE c.relnamespace = 'pgboss'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm')
  LOOP
    EXECUTE format('ALTER %s pgboss.%I OWNER TO creavent_api',
      CASE o.relkind WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' ELSE 'TABLE' END, o.relname);
  END LOOP;
  -- Sequences no table owns.
  FOR o IN
    SELECT c.relname FROM pg_class c
    WHERE c.relnamespace = 'pgboss'::regnamespace AND c.relkind = 'S'
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype IN ('a', 'i'))
  LOOP
    EXECUTE format('ALTER SEQUENCE pgboss.%I OWNER TO creavent_api', o.relname);
  END LOOP;
  FOR o IN SELECT p.oid::regprocedure AS sig FROM pg_proc p WHERE p.pronamespace = 'pgboss'::regnamespace LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO creavent_api', o.sig);
  END LOOP;
  -- Enums, domains and standalone composite types; array types follow.
  FOR o IN
    SELECT t.typname FROM pg_type t
    WHERE t.typnamespace = 'pgboss'::regnamespace AND t.typtype IN ('e', 'd', 'c')
      AND (t.typrelid = 0 OR (SELECT relkind FROM pg_class WHERE oid = t.typrelid) = 'c')
  LOOP
    EXECUTE format('ALTER TYPE pgboss.%I OWNER TO creavent_api', o.typname);
  END LOOP;
END $$;

-- Until DATABASE_URL moves to creavent_api, the worker runs as this role, and
-- anything pg-boss makes then must still be usable afterwards.
ALTER DEFAULT PRIVILEGES IN SCHEMA pgboss GRANT ALL ON TABLES TO creavent_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA pgboss GRANT ALL ON SEQUENCES TO creavent_api;
ALTER DEFAULT PRIVILEGES IN SCHEMA pgboss GRANT EXECUTE ON FUNCTIONS TO creavent_api;
