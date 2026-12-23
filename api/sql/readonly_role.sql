-- Read-only database role for the API (cijene_api). Safe to run many times.
--
-- Run this file in Neon's SQL Editor while signed in as the owner role (the one the daily
-- import uses), so that tables the import creates later are readable too.
-- It creates the role itself, with a random throw-away password nobody sees (Neon's
-- "Reset password" refuses roles without one). Create it here, not on Neon's Roles page:
-- a role made on the Roles page cannot get the two settings at the end (Neon answers
-- "permission denied to alter role"; found on 3 Dec 2026).
-- Afterwards: Neon console -> Roles -> cijene_api -> Reset password, and put that password
-- only into the Cloudflare Hyperdrive connection string (never into GitHub or chat).
-- It can only read: it cannot change, add or delete anything, even if the API had a bug.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cijene_api') THEN
    EXECUTE format('CREATE ROLE cijene_api LOGIN PASSWORD %L', md5(random()::text));
  END IF;
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO cijene_api', current_database());
END $$;

GRANT USAGE ON SCHEMA public TO cijene_api;
REVOKE CREATE ON SCHEMA public FROM cijene_api;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO cijene_api;
-- Tables and views created later by the owner role (which runs this file) become readable as well.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO cijene_api;

-- Every session of this role is read-only and stops queries that run too long.
ALTER ROLE cijene_api SET default_transaction_read_only = on;
ALTER ROLE cijene_api SET statement_timeout = '5s';
