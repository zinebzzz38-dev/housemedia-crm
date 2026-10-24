-- HouseMedia CRM — Phase 2a, migration 5 of 7
-- Keep public.profiles in step with auth.users.
--
--   * New auth user      -> profile with status 'pending' + baseline 'member' role. Never active.
--                           Anonymous users and users without an email are rejected.
--   * Email confirmed    -> if an open, unexpired invitation from an active admin exists for that email,
--                           the pending account becomes active and the invitation is marked accepted.
--   * Email changed      -> copied to the profile.
--
-- The inviter comes only from public.account_invitations, which only an active admin can write. Neither
-- raw_user_meta_data (user-editable) nor raw_app_meta_data is used for authorization or provenance;
-- user metadata supplies the display name only.

create function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  inviter uuid;
begin
  if coalesce(new.is_anonymous, false) then
    raise exception 'HouseMedia does not allow anonymous accounts' using errcode = '42501';
  end if;

  if nullif(btrim(new.email), '') is null then
    raise exception 'HouseMedia team accounts require an email address' using errcode = '23502';
  end if;

  -- Recorded for provenance only; this does not activate anything.
  select i.invited_by
    into inviter
  from public.account_invitations i
  where i.email = lower(btrim(new.email))
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
    and private.user_is_active_admin(i.invited_by);

  insert into public.profiles (id, email, full_name, invited_by)
  values (
    new.id,
    new.email,
    left(coalesce(btrim(new.raw_user_meta_data ->> 'full_name'), ''), 200),
    inviter
  );

  insert into public.user_roles (user_id, role, granted_by)
  values (new.id, 'member', inviter);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_auth_user();

-- Activation happens only on the transition "email not confirmed" -> "confirmed", i.e. when the invitee
-- proves control of the invited mailbox. Accounts inserted already confirmed (e.g. created in the
-- dashboard with auto-confirm) are not activated here; an admin activates them explicitly.
--
-- Concurrency: the open invitation is locked first (so it cannot be revoked mid-acceptance), then the
-- inviter's profile row and admin-role row are locked FOR SHARE, and only then is "inviter is an active
-- admin" checked. FOR SHARE conflicts with the row lock taken by deactivating the inviter (UPDATE of
-- profiles) or revoking their admin role (DELETE from user_roles), so:
--   * if such a change is in flight, acceptance waits for it, then re-reads and refuses if it committed;
--   * if acceptance locks first, the change waits until the acceptance commits.
-- Either way the inviter was an active admin at the moment of acceptance. The deactivating side never
-- waits on rows this trigger holds (invitation, invitee profile), so the two cannot deadlock.
create function private.handle_auth_user_email_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitation_id uuid;
  inviter uuid;
begin
  select i.id, i.invited_by
    into invitation_id, inviter
  from public.account_invitations i
  where i.email = lower(btrim(new.email))
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  for update;

  if invitation_id is null then
    return new;
  end if;

  perform 1 from public.profiles p where p.id = inviter for share;
  perform 1 from public.user_roles r where r.user_id = inviter and r.role = 'admin' for share;

  -- New statement, new snapshot: sees any deactivation / revocation that committed while we waited.
  if not private.user_is_active_admin(inviter) then
    return new;
  end if;

  update public.profiles p
  set status = 'active',
      activated_by = inviter,
      invited_by = coalesce(p.invited_by, inviter)
  where p.id = new.id
    and p.status = 'pending';

  if found then
    update public.account_invitations
    set accepted_at = now(),
        accepted_user_id = new.id
    where id = invitation_id;
  end if;

  return new;
end;
$$;

create trigger on_auth_user_email_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function private.handle_auth_user_email_confirmed();

create function private.handle_auth_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set email = new.email
  where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function private.handle_auth_user_email_change();

revoke execute on function
  private.handle_new_auth_user(),
  private.handle_auth_user_email_confirmed(),
  private.handle_auth_user_email_change()
from public, anon, authenticated, service_role;

-- Accounts that already exist in auth.users (the remote project is not assumed to be empty) get a
-- 'pending' profile with only the 'member' role, so no unknown account gains access. The owner's account
-- is activated by the bootstrap function; an admin activates anyone else deliberately.
-- Anonymous users and users without an email get no profile (and therefore no access).
-- ON CONFLICT DO NOTHING also skips any account whose email duplicates another (case-insensitively).
do $$
declare
  existing_users integer;
  backfilled integer;
begin
  select count(*) into existing_users from auth.users;

  insert into public.profiles (id, email)
  select u.id, u.email
  from auth.users u
  where not coalesce(u.is_anonymous, false)
    and nullif(btrim(u.email), '') is not null
  on conflict do nothing;
  get diagnostics backfilled = row_count;

  insert into public.user_roles (user_id, role)
  select p.id, 'member'
  from public.profiles p
  on conflict (user_id, role) do nothing;

  if existing_users > 0 then
    raise notice 'HouseMedia: % pre-existing auth user(s); % received a pending profile, % skipped (anonymous, no email, or duplicate email). Review before activating anyone.',
      existing_users, backfilled, existing_users - backfilled;
  end if;
end
$$;
