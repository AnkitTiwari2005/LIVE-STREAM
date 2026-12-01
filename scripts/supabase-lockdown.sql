-- Supabase hardening for an app that talks to Postgres ONLY through Prisma/NestJS (never via supabase-js).
-- Supabase exposes every table in schema "public" over HTTPS (/rest/v1/*) to the `anon` / `authenticated` roles
-- using the publishable key. This script makes that impossible even if the Data API is ever switched back on.
--
-- Run in the Supabase SQL Editor (or psql with the SESSION pooler URL, as the `postgres` role):
--   1) once, BEFORE importing production data
--   2) again right after the import
--   3) again after EVERY `prisma migrate deploy` that adds tables (new tables are not RLS-protected by default)
-- Idempotent and safe to re-run. It does not touch data. Prisma keeps working because the table owner
-- (`postgres`) is not subject to RLS (never use FORCE ROW LEVEL SECURITY here).
-- ALSO: Dashboard -> Project Settings -> Data API -> disable the Data API entirely (primary control).

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;

REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON SCHEMA public FROM anon, authenticated;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.tablename);
  END LOOP;
END $$;

-- Verification (expect: 0 rows from both queries)
SELECT tablename AS table_without_rls FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity;
SELECT grantee, table_name, privilege_type FROM information_schema.role_table_grants
WHERE table_schema = 'public' AND grantee IN ('anon', 'authenticated');
