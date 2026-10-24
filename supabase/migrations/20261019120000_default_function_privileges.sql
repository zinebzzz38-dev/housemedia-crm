-- HouseMedia CRM — Phase 2a hardening, migration 8
-- Stop PUBLIC from receiving EXECUTE on functions created in the future.
--
-- Migration 1 ran `alter default privileges in schema private revoke execute on functions from public`.
-- Per-schema default privileges are added to the global defaults and cannot remove anything granted
-- globally, and PUBLIC's EXECUTE on new functions is a global (built-in) default, so that statement stored
-- nothing: a function created later in `private` would still be executable by PUBLIC unless it revoked
-- explicitly. The twenty existing functions all revoke explicitly and are not affected.
--
-- The only way to change it is the global default of the role that creates the functions. Migrations run
-- as `postgres`, which owns every function in `private`.
--
-- Effect, for functions created by `postgres` from now on, in every schema:
--   * PUBLIC no longer receives EXECUTE; the owner keeps it.
--   * In `public`, Supabase's per-schema defaults still grant EXECUTE to anon, authenticated and
--     service_role, so the Data API behaves as before.
--   * Any other role (e.g. supabase_auth_admin for an auth hook) needs an explicit GRANT.
-- Functions created by other roles are not covered; supabase/tests/database checks that no function in
-- `private` is executable by PUBLIC, anon or service_role, whoever created it.
-- To undo: alter default privileges for role postgres grant execute on functions to public;

alter default privileges for role postgres revoke execute on functions from public;

-- Fail the migration if any existing function in `private` is reachable by a role that should never call it.
do $$
declare
  exposed text;
begin
  select string_agg(format('%s → %s', p.oid::regprocedure, r.rolname), ', ')
    into exposed
  from pg_proc p
  cross join (values ('public'), ('anon'), ('service_role')) as r (rolname)
  where p.pronamespace = 'private'::regnamespace
    and has_function_privilege(r.rolname, p.oid, 'EXECUTE');

  if exposed is not null then
    raise exception 'HouseMedia: functions in schema private are executable by API roles: %', exposed;
  end if;
end
$$;
