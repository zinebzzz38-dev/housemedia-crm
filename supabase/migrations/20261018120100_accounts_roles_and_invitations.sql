-- HouseMedia CRM — Phase 2a, migration 2 of 7
-- Team accounts (public.profiles), their global roles (public.user_roles), and admin invitations
-- (public.account_invitations).
--
-- Every API role's privileges are revoked right after each table is created, and RLS is enabled, so
-- nothing is reachable until migration 6 grants exactly what the policies are designed for.

-- One row per auth.users account. Accounts are deactivated, never deleted, so the history of who
-- sourced / created / owns records stays intact. The FK to auth.users is ON DELETE RESTRICT: deleting
-- the auth user of someone with a profile fails until that is handled deliberately.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  -- Copied from auth.users by trigger (migration 5); not writable through the API.
  email text,
  full_name text not null default '',
  preferred_locale public.app_locale not null default 'en',
  status public.account_status not null default 'pending',
  activated_at timestamptz,
  activated_by uuid references public.profiles (id) on delete restrict,
  deactivated_at timestamptz,
  deactivated_by uuid references public.profiles (id) on delete restrict,
  -- The admin whose invitation this account was created from (see account_invitations).
  invited_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint profiles_full_name_length check (char_length(full_name) <= 200),
  constraint profiles_email_length check (email is null or char_length(email) <= 320),
  -- Activation / deactivation metadata always matches the status (maintained by the guard trigger).
  constraint profiles_status_consistent check (
    (status = 'pending'
      and activated_at is null and activated_by is null
      and deactivated_at is null and deactivated_by is null)
    or (status = 'active'
      and activated_at is not null
      and deactivated_at is null and deactivated_by is null)
    or (status = 'deactivated'
      and deactivated_at is not null)
  )
);

revoke all on table public.profiles from public, anon, authenticated, service_role;
alter table public.profiles enable row level security;

comment on table public.profiles is 'HouseMedia team accounts. One row per auth.users account; deactivate instead of deleting.';

create unique index profiles_email_key on public.profiles (lower(email)) where email is not null;
create index profiles_status_idx on public.profiles (status);
create index profiles_activated_by_idx on public.profiles (activated_by) where activated_by is not null;
create index profiles_deactivated_by_idx on public.profiles (deactivated_by) where deactivated_by is not null;
create index profiles_invited_by_idx on public.profiles (invited_by) where invited_by is not null;

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create trigger profiles_prevent_truncate
  before truncate on public.profiles
  for each statement execute function private.prevent_truncate();

-- Global roles: one row per (user, role). Granting = insert, revoking = delete; rows are never updated.
create table public.user_roles (
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.app_role not null,
  granted_by uuid references public.profiles (id) on delete restrict,
  granted_at timestamptz not null default now(),
  primary key (user_id, role)
);

revoke all on table public.user_roles from public, anon, authenticated, service_role;
alter table public.user_roles enable row level security;

comment on table public.user_roles is 'Global roles per account. A user may hold several. Only admins grant or revoke.';

-- "Who are the admins / strategists?" and the active-admin count in the last-admin guard.
create index user_roles_role_user_idx on public.user_roles (role, user_id);
create index user_roles_granted_by_idx on public.user_roles (granted_by) where granted_by is not null;

create trigger user_roles_prevent_truncate
  before truncate on public.user_roles
  for each statement execute function private.prevent_truncate();

-- Admin invitations. An admin creates one through the app (under RLS, so the database itself verifies
-- the inviter is an active admin) before the server sends the Supabase invite email. When the invitee
-- confirms their email, the matching open invitation activates their account and records the inviter.
-- An auth account created without a valid invitation stays `pending`.
create table public.account_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  invited_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_user_id uuid references public.profiles (id) on delete restrict,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete restrict,

  -- Emails are stored normalised (the guard trigger lower-cases and trims them before this check).
  constraint account_invitations_email_format check (
    email = lower(btrim(email))
    and char_length(email) between 3 and 320
    and email like '%_@_%'
  ),
  constraint account_invitations_expiry_window check (
    expires_at > created_at
    and expires_at <= created_at + interval '30 days'
  ),
  constraint account_invitations_accepted_consistent check ((accepted_at is null) = (accepted_user_id is null)),
  constraint account_invitations_revoked_consistent check (revoked_at is not null or revoked_by is null),
  constraint account_invitations_single_outcome check (accepted_at is null or revoked_at is null)
);

revoke all on table public.account_invitations from public, anon, authenticated, service_role;
alter table public.account_invitations enable row level security;

comment on table public.account_invitations is 'Admin-issued invitations. Only an open, unexpired invitation from an active admin can activate a new account.';

-- At most one open invitation per email. To re-invite, revoke the open one first.
create unique index account_invitations_one_open_per_email
  on public.account_invitations (email)
  where accepted_at is null and revoked_at is null;
create index account_invitations_invited_by_idx on public.account_invitations (invited_by);
create index account_invitations_accepted_user_idx on public.account_invitations (accepted_user_id) where accepted_user_id is not null;
create index account_invitations_revoked_by_idx on public.account_invitations (revoked_by) where revoked_by is not null;

create trigger account_invitations_prevent_truncate
  before truncate on public.account_invitations
  for each statement execute function private.prevent_truncate();
