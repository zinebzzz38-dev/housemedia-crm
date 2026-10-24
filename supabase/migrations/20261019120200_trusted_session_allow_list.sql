-- HouseMedia CRM — Phase 2a hardening, migration 10
-- private.is_trusted_session(): trust only known internal login roles.
--
-- Before: a session was trusted when current_user was not anon / authenticated / service_role and no JWT
-- role claim was present. Inside a SECURITY DEFINER function current_user is the owner, so the JWT claim
-- was the only thing marking an API request as untrusted; a definer function that cleared
-- request.jwt.claims would have made the request trusted. Any other login role was trusted by default.
--
-- After: the login role (session_user, unchanged by SET ROLE and SECURITY DEFINER) must also be one of
--   * postgres            — migrations (Supabase CLI) and Studio's SQL editor (pg-meta);
--   * supabase_auth_admin — the Auth server, whose triggers on auth.users create and activate profiles.
-- Every Data API request logs in as `authenticator` (PostgREST), so it is never trusted, whatever happens
-- to its claims. Other login roles (supabase_admin used by Realtime, supabase_storage_admin, read-only,
-- ETL, pgbouncer, ...) are now untrusted. The other two conditions are kept.
-- Verified locally with real requests: supabase/tests/e2e/trust-and-auth.e2e.mjs.
--
-- CREATE OR REPLACE keeps the existing grants (EXECUTE for authenticated only).

create or replace function private.is_trusted_session()
returns boolean
language sql
stable
set search_path = ''
as $$
  select session_user in ('postgres', 'supabase_auth_admin')
    and current_user not in ('anon', 'authenticated', 'service_role')
    and private.request_jwt_role() is null;
$$;
