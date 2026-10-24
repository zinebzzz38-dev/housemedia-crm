-- HouseMedia CRM — Phase 2a, migration 1 of 7
-- Preflight checks and shared foundations: the `private` schema, enums, and shared trigger functions.
--
-- The remote database is not assumed to be empty. If an object this phase creates already exists,
-- the migration stops with a clear message instead of merging silently with an unknown schema.

do $$
declare
  conflicts text;
  foreign_triggers text;
begin
  select string_agg(format('%I.%I', n.nspname, c.relname), ', ')
    into conflicts
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in ('profiles', 'user_roles', 'account_invitations');

  if conflicts is not null then
    raise exception 'HouseMedia preflight: % already exist in the target database. Review the existing schema before applying these migrations.', conflicts;
  end if;

  if exists (select 1 from pg_namespace where nspname = 'private') then
    raise exception 'HouseMedia preflight: schema "private" already exists. Review it before applying these migrations.';
  end if;

  if exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typname in ('app_role', 'app_locale', 'account_status')
  ) then
    raise exception 'HouseMedia preflight: type public.app_role, public.app_locale or public.account_status already exists.';
  end if;

  -- Triggers left on auth.users by an earlier experiment (e.g. a tutorial "handle_new_user") would run
  -- alongside ours. Ours have fixed names; anything else is reported so it can be reviewed.
  select string_agg(tgname, ', ')
    into foreign_triggers
  from pg_trigger
  where tgrelid = 'auth.users'::regclass
    and not tgisinternal;

  if foreign_triggers is not null then
    if foreign_triggers ~ '(^|, )(on_auth_user_created|on_auth_user_email_changed|on_auth_user_email_confirmed)(,|$)' then
      raise exception 'HouseMedia preflight: auth.users already has a trigger with a name this migration uses: %', foreign_triggers;
    end if;
    raise notice 'HouseMedia preflight: auth.users already has other triggers (%). Review them; they are left untouched.', foreign_triggers;
  end if;
end
$$;

-- Schema for security helpers, trigger functions and internal state. It is not listed in the Data API's
-- exposed schemas, so nothing in it can be reached over REST/GraphQL. Only `authenticated` gets USAGE,
-- so that RLS policies and triggers evaluated as that role can call the functions granted to it.
create schema private;

revoke all on schema private from public;
grant usage on schema private to authenticated;

-- New functions in `private` are not executable by everyone by default (Postgres grants EXECUTE to PUBLIC).
-- This applies to functions created by the role running the migrations; every function below also
-- revokes explicitly.
alter default privileges in schema private revoke execute on functions from public;

-- Global roles. A user may hold several (e.g. the owner is admin + strategist); they are rows in
-- public.user_roles, never a single column, so every permission is an explicit grant.
-- Per-project roles (strategist / project manager / contributor on one project) are a separate concept
-- and arrive with projects in Phase 4.
create type public.app_role as enum ('admin', 'strategist', 'project_manager', 'member');

-- Interface languages. Labels for enum codes live in messages/en.json and messages/ar.json.
create type public.app_locale as enum ('en', 'ar');

-- Account lifecycle. Every new account starts `pending` and has no access until it is activated by an
-- admin invitation that the invitee accepts, by an admin directly, or (once) by the first-admin bootstrap.
-- An account never returns to `pending`.
create type public.account_status as enum ('pending', 'active', 'deactivated');

create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- TRUNCATE skips row-level triggers (including the last-admin guard), so it is refused outright on
-- account tables, for every role.
create function private.prevent_truncate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'TRUNCATE is not allowed on %.%', tg_table_schema, tg_table_name
    using errcode = '42501';
end;
$$;

revoke execute on function private.set_updated_at(), private.prevent_truncate()
from public, anon, authenticated, service_role;
