-- HouseMedia CRM — Phase 2a, migration 7 of 7
-- One-time bootstrap of the first administrator (the agency owner).
--
-- This migration creates the function and its state table only. It does not create an account or grant
-- any role, and the owner's email never appears in the repository.
--
-- Procedure (run later, once, by whoever controls the Supabase project):
--   1. Dashboard → Authentication: confirm public sign-up and anonymous sign-ins are disabled and custom
--      SMTP is configured.
--   2. Dashboard → Authentication → Users → "Invite user" with the owner's email. (No invitation row
--      exists yet, so the account is created 'pending' and stays pending after the owner accepts.)
--   3. The owner opens the invite link and sets their password (this confirms the email address).
--   4. Dashboard → SQL Editor, running as the database owner (not an impersonated user):
--        select private.bootstrap_first_admin('<owner email>');
--      The owner's account becomes active with the admin + strategist roles.
--   5. The owner enrols TOTP MFA once the auth UI exists.
--
-- One-time guarantee: a permanent row in private.bootstrap_state. Its primary key admits exactly one row,
-- update / delete / truncate are refused, and no API role has any privilege on it. A second call fails
-- even if the admin role rows were later lost.
-- Only privileged database sessions can execute the function: it is not exposed through the Data API,
-- EXECUTE is revoked from every API role, and it refuses any request that carries a JWT.

create table private.bootstrap_state (
  singleton boolean primary key default true,
  admin_user_id uuid not null references public.profiles (id) on delete restrict,
  completed_at timestamptz not null default now(),
  constraint bootstrap_state_singleton check (singleton)
);

revoke all on table private.bootstrap_state from public, anon, authenticated, service_role;
alter table private.bootstrap_state enable row level security;

create function private.prevent_bootstrap_state_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The first-admin bootstrap record is permanent' using errcode = '42501';
end;
$$;

create trigger bootstrap_state_immutable
  before update or delete on private.bootstrap_state
  for each row execute function private.prevent_bootstrap_state_change();

create trigger bootstrap_state_prevent_truncate
  before truncate on private.bootstrap_state
  for each statement execute function private.prevent_truncate();

create function private.bootstrap_first_admin(owner_email text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  target uuid;
begin
  if not private.is_trusted_session() then
    raise exception 'bootstrap_first_admin can only be run from the SQL editor as the database owner' using errcode = '42501';
  end if;

  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'bootstrap_first_admin must run at READ COMMITTED isolation' using errcode = '25001';
  end if;

  -- Same lock as the last-admin guard (migration 4): serialises concurrent bootstrap attempts.
  perform pg_advisory_xact_lock(4865724310010001);

  if exists (select 1 from private.bootstrap_state) then
    raise exception 'The first administrator has already been bootstrapped. This can only happen once; further admins are granted in the app.';
  end if;

  if exists (select 1 from public.user_roles r where r.role = 'admin') then
    raise exception 'An administrator already exists. Bootstrap is only for an empty team.';
  end if;

  select p.id
    into target
  from public.profiles p
  where lower(p.email) = lower(btrim(owner_email));

  if target is null then
    raise exception 'No account found for that email. Invite the owner from Authentication → Users first.';
  end if;

  if not exists (
    select 1
    from auth.users u
    where u.id = target
      and u.email_confirmed_at is not null
      and not coalesce(u.is_anonymous, false)
  ) then
    raise exception 'The owner has not accepted the invitation yet (email not confirmed).';
  end if;

  -- Permanent one-time marker first: the primary key rejects any second bootstrap.
  insert into private.bootstrap_state (admin_user_id) values (target);

  update public.profiles
  set status = 'active'
  where id = target
    and status <> 'active';

  insert into public.user_roles (user_id, role)
  values
    (target, 'admin'),
    (target, 'strategist')
  on conflict (user_id, role) do nothing;

  return target;
end;
$$;

revoke execute on function
  private.prevent_bootstrap_state_change(),
  private.bootstrap_first_admin(text)
from public, anon, authenticated, service_role;
