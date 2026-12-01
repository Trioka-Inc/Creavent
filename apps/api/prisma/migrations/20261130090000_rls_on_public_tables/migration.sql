-- Row level security on every table in public, with no policies (docs/deploy-free.md §4). Supabase's Data API
-- reaches public as anon and authenticated, which RLS now shuts out. The API connects as the tables' owner,
-- which RLS does not restrict, so the app is unchanged.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END $$;
