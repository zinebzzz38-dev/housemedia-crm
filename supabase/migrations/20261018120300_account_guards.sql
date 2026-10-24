-- HouseMedia CRM — Phase 2a, migration 4 of 7
-- Triggers that enforce account rules RLS alone cannot express:
--   * only admins can change an account's status, and an account never returns to `pending`;
--   * activation / deactivation metadata is derived, not taken from the request;
--   * profiles are never deleted by a request (accounts are deactivated);
--   * invitations record the real inviter, must come from an active admin, can only be revoked (by an
--     admin), and are never deleted;
--   * only admins grant / revoke roles, granted_by records the real granter, role rows are never
--     updated in place;
--   * the last active admin can never be deactivated, demoted, or removed.
--
-- Whether these rules apply is decided by private.is_trusted_session(): any request carrying a JWT
-- (anon, authenticated, or service_role) is untrusted, including inside SECURITY DEFINER functions it
-- reaches, so a future elevated-rights function cannot be used to bypass them. Only sessions outside the
-- Data API (SQL editor, migrations, the Auth server's triggers) are trusted.

-- Shared key for every admin-set change (last-admin guard and first-admin bootstrap).
-- A fixed constant, so it is stable across Postgres versions.
--   pg_advisory_xact_lock(4865724310010001)

-- ---------------------------------------------------------------------------------------------------
-- profiles: BEFORE UPDATE (SECURITY INVOKER)
-- ---------------------------------------------------------------------------------------------------
create function private.guard_profile_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  trusted constant boolean := private.is_trusted_session();
begin
  if new.id is distinct from old.id then
    raise exception 'profiles.id cannot be changed' using errcode = '42501';
  end if;

  if not trusted then
    -- Column grants already prevent these; checked again as defense in depth.
    if new.email is distinct from old.email
       or new.invited_by is distinct from old.invited_by
       or new.created_at is distinct from old.created_at then
      raise exception 'This profile field cannot be changed through the API' using errcode = '42501';
    end if;

    if new.status is distinct from old.status and not private.is_admin() then
      raise exception 'Only administrators can change account status' using errcode = '42501';
    end if;
  end if;

  if new.status is distinct from old.status then
    if new.status = 'pending' then
      raise exception 'An account cannot be returned to pending' using errcode = '22023';
    end if;

    if new.status = 'active' then
      new.activated_at := now();
      -- Untrusted: always the acting admin. Trusted callers (the invitation trigger) may name the activator.
      if not trusted or new.activated_by is not distinct from old.activated_by then
        new.activated_by := (select auth.uid());
      end if;
      new.deactivated_at := null;
      new.deactivated_by := null;
    else
      new.deactivated_at := now();
      if not trusted or new.deactivated_by is not distinct from old.deactivated_by then
        new.deactivated_by := (select auth.uid());
      end if;
      new.activated_at := old.activated_at;
      new.activated_by := old.activated_by;
    end if;
  else
    new.activated_at := old.activated_at;
    new.activated_by := old.activated_by;
    new.deactivated_at := old.deactivated_at;
    new.deactivated_by := old.deactivated_by;
  end if;

  return new;
end;
$$;

create trigger profiles_guard_update
  before update on public.profiles
  for each row execute function private.guard_profile_update();

-- ---------------------------------------------------------------------------------------------------
-- profiles: BEFORE DELETE (SECURITY INVOKER)
-- Accounts are deactivated, never deleted, by any request. No API role has DELETE on profiles; this also
-- covers a SECURITY DEFINER function reached by a request. Trusted maintenance from the SQL editor is
-- still possible, subject to the foreign keys and the last-admin guard (via the user_roles cascade).
-- ---------------------------------------------------------------------------------------------------
create function private.guard_profile_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_trusted_session() then
    raise exception 'Accounts cannot be deleted; deactivate them instead' using errcode = '42501';
  end if;
  return old;
end;
$$;

create trigger profiles_guard_delete
  before delete on public.profiles
  for each row execute function private.guard_profile_delete();

-- ---------------------------------------------------------------------------------------------------
-- account_invitations: BEFORE INSERT OR UPDATE (SECURITY INVOKER)
-- ---------------------------------------------------------------------------------------------------
create function private.guard_invitation()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  trusted constant boolean := private.is_trusted_session();
begin
  if tg_op = 'INSERT' then
    new.email := lower(btrim(new.email));
    new.created_at := now();
    new.accepted_at := null;
    new.accepted_user_id := null;
    new.revoked_at := null;
    new.revoked_by := null;

    if not trusted then
      -- The inviter is always the caller, and the caller must be an active admin.
      new.invited_by := (select auth.uid());
      if not private.is_admin() then
        raise exception 'Only active administrators can invite team members' using errcode = '42501';
      end if;
    elsif not private.user_is_active_admin(new.invited_by) then
      raise exception 'invited_by must be an active administrator' using errcode = '42501';
    end if;

    return new;
  end if;

  -- UPDATE
  if new.id is distinct from old.id
     or new.email is distinct from old.email
     or new.invited_by is distinct from old.invited_by
     or new.created_at is distinct from old.created_at
     or new.expires_at is distinct from old.expires_at then
    raise exception 'Invitation details cannot be changed; revoke it and create a new one' using errcode = '42501';
  end if;

  if old.accepted_at is not null or old.revoked_at is not null then
    raise exception 'This invitation is already closed' using errcode = '42501';
  end if;

  if not trusted then
    -- The only change a request may make is an active admin revoking an open invitation.
    if not private.is_admin() then
      raise exception 'Only active administrators can revoke invitations' using errcode = '42501';
    end if;
    if new.revoked_at is null or new.accepted_at is not null or new.accepted_user_id is not null then
      raise exception 'Invitations can only be revoked through the API' using errcode = '42501';
    end if;
    new.revoked_at := now();
    new.revoked_by := (select auth.uid());
  end if;

  return new;
end;
$$;

create trigger account_invitations_guard
  before insert or update on public.account_invitations
  for each row execute function private.guard_invitation();

-- ---------------------------------------------------------------------------------------------------
-- account_invitations: BEFORE DELETE — invitations are history (who invited whom, revocations) and are
-- never deleted, by any session. Close an invitation by revoking it.
-- ---------------------------------------------------------------------------------------------------
create function private.prevent_invitation_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Invitations cannot be deleted; revoke them instead' using errcode = '42501';
end;
$$;

create trigger account_invitations_prevent_delete
  before delete on public.account_invitations
  for each row execute function private.prevent_invitation_delete();

-- ---------------------------------------------------------------------------------------------------
-- user_roles: BEFORE INSERT OR DELETE (SECURITY INVOKER)
-- RLS already limits grants and revocations to admins; this repeats the check so it also holds if a
-- request reaches user_roles through a SECURITY DEFINER function (which bypasses RLS), and stamps the
-- real granter.
-- ---------------------------------------------------------------------------------------------------
create function private.guard_role_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_trusted_session() then
    if not private.is_admin() then
      raise exception 'Only administrators can grant or revoke roles' using errcode = '42501';
    end if;
    if tg_op = 'INSERT' then
      new.granted_by := (select auth.uid());
      new.granted_at := now();
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger user_roles_guard_change
  before insert or delete on public.user_roles
  for each row execute function private.guard_role_change();

-- ---------------------------------------------------------------------------------------------------
-- Last-admin protection (SECURITY DEFINER so the count sees every row regardless of the caller's RLS).
-- Applies to every session, including the SQL editor.
--
-- Concurrency: every change that could reduce the number of active admins takes the same transaction-
-- level advisory lock, then counts. Under READ COMMITTED each statement takes a fresh snapshot, so the
-- count runs after the lock and sees any competing change that committed first. Under REPEATABLE READ /
-- SERIALIZABLE the count would use a snapshot from before the lock, so such changes are refused.
-- Lock order is always: the changed row (taken by the UPDATE/DELETE itself), then the advisory lock; the
-- count takes no row locks, so two such changes cannot deadlock.
-- ---------------------------------------------------------------------------------------------------
create function private.protect_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  departing uuid;
begin
  if tg_table_name = 'user_roles' then
    if tg_op = 'UPDATE' then
      raise exception 'Role grants cannot be modified; revoke (delete) and grant (insert) instead' using errcode = '42501';
    end if;

    -- DELETE: only matters for the admin role of an active account.
    if old.role <> 'admin'
       or not exists (select 1 from public.profiles p where p.id = old.user_id and p.status = 'active') then
      return old;
    end if;
    departing := old.user_id;
  else
    -- profiles UPDATE: only matters when an active admin stops being active.
    if not (old.status = 'active' and new.status <> 'active')
       or not exists (select 1 from public.user_roles r where r.user_id = old.id and r.role = 'admin') then
      return new;
    end if;
    departing := old.id;
  end if;

  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Administrator changes must run at READ COMMITTED isolation' using errcode = '25001';
  end if;

  perform pg_advisory_xact_lock(4865724310010001);

  if private.active_admin_count(departing) = 0 then
    if tg_table_name = 'user_roles' then
      raise exception 'Cannot remove the admin role from the last active administrator' using errcode = 'P0001';
    end if;
    raise exception 'Cannot deactivate the last active administrator' using errcode = 'P0001';
  end if;

  if tg_table_name = 'user_roles' then
    return old;
  end if;
  return new;
end;
$$;

create trigger user_roles_protect_last_admin
  before update or delete on public.user_roles
  for each row execute function private.protect_last_admin();

create trigger profiles_protect_last_admin
  before update of status on public.profiles
  for each row execute function private.protect_last_admin();

-- Trigger functions are never called directly.
revoke execute on function
  private.guard_profile_update(),
  private.guard_profile_delete(),
  private.guard_invitation(),
  private.prevent_invitation_delete(),
  private.guard_role_change(),
  private.protect_last_admin()
from public, anon, authenticated, service_role;
