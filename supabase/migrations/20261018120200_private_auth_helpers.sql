-- HouseMedia CRM — Phase 2a, migration 3 of 7
-- Helper functions used by RLS policies and guard triggers.
--
-- SECURITY DEFINER helpers: policies on profiles / user_roles need to read those same tables. Running the
-- lookup as the function owner (which bypasses RLS) avoids policies that recursively trigger themselves.
-- Each one:
--   * has `set search_path = ''` and schema-qualifies everything, so it cannot be hijacked by objects
--     created in another schema;
--   * answers a yes/no question and leaks nothing else;
--   * is STABLE, and policies call it as `(select private.fn())` so Postgres evaluates it once per query.
-- Roles are read from public.user_roles only. auth user_metadata is never used for authorization.

-- ---------------------------------------------------------------------------------------------------
-- Who is calling? (SECURITY INVOKER — they must see the real caller.)
-- ---------------------------------------------------------------------------------------------------

-- The `role` claim of the JWT on the current request, or NULL outside the Data API (SQL editor,
-- migrations, the Auth server's own connection). PostgREST sets request.jwt.claims; older versions set
-- request.jwt.claim.role.
create function private.request_jwt_role()
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(
    coalesce(
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      current_setting('request.jwt.claim.role', true)
    ),
    ''
  );
$$;

-- True only for sessions outside the Data API: the SQL editor / migrations (database owner) and the Auth
-- server's own connection (whose triggers run as the owner). Any request that carries a JWT — anon,
-- authenticated, or service_role (the secret key) — is untrusted, and stays untrusted inside any
-- SECURITY DEFINER function it reaches (where current_user becomes the function owner but the JWT claims
-- remain). Guards use this — never current_user alone — to decide whether account rules apply.
-- An untrusted request without a user (e.g. the secret key) has auth.uid() = NULL, so every admin check
-- fails for it.
create function private.is_trusted_session()
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_user not in ('anon', 'authenticated', 'service_role')
    and private.request_jwt_role() is null;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Questions about the calling user (SECURITY DEFINER, granted to `authenticated` for RLS).
-- ---------------------------------------------------------------------------------------------------

-- True when the caller's account is active. Every policy requires this, so a pending or deactivated
-- account has no access, even while its JWT is still valid.
create function private.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = (select auth.uid())
      and p.status = 'active'
  );
$$;

-- True when the caller is active and holds the given global role.
create function private.has_role(required_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles r
    join public.profiles p on p.id = r.user_id
    where r.user_id = (select auth.uid())
      and r.role = required_role
      and p.status = 'active'
  );
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('admin');
$$;

-- ---------------------------------------------------------------------------------------------------
-- Internal helpers (SECURITY DEFINER, not granted to any API role; used by triggers that run as owner).
-- ---------------------------------------------------------------------------------------------------

-- True when the given user is an active admin.
create function private.user_is_active_admin(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles r
    join public.profiles p on p.id = r.user_id
    where r.user_id = target_user
      and r.role = 'admin'
      and p.status = 'active'
  );
$$;

-- Number of active admins, optionally ignoring one user.
create function private.active_admin_count(excluding_user uuid default null)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct r.user_id)::integer
  from public.user_roles r
  join public.profiles p on p.id = r.user_id
  where r.role = 'admin'
    and p.status = 'active'
    and (excluding_user is null or r.user_id <> excluding_user);
$$;

revoke execute on function
  private.request_jwt_role(),
  private.is_trusted_session(),
  private.is_active_user(),
  private.has_role(public.app_role),
  private.is_admin(),
  private.user_is_active_admin(uuid),
  private.active_admin_count(uuid)
from public, anon, authenticated, service_role;

-- Policies and invoker triggers are evaluated as the requesting role, so `authenticated` must be able
-- to call these. `service_role` writes nothing to account tables (migration 6) and needs none of them.
grant execute on function
  private.request_jwt_role(),
  private.is_trusted_session(),
  private.is_active_user(),
  private.has_role(public.app_role),
  private.is_admin()
to authenticated;
