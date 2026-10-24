-- HouseMedia CRM — Phase 2a, migration 6 of 7
-- Table privileges and Row Level Security policies for profiles, user_roles and account_invitations.
--
-- Migration 2 revoked every privilege from the API roles as each table was created. This migration grants
-- back only what the policies are designed for; RLS then decides which rows.
--   * anon (signed-out visitors): nothing.
--   * authenticated: narrow column-level grants below.
--   * service_role (secret key, server-only): SELECT only. It bypasses RLS but cannot insert, update,
--     delete or truncate account data. Its requests are also untrusted inside any SECURITY DEFINER
--     function (private.is_trusted_session), where every admin check fails for it, so the secret key
--     cannot create admins, activate accounts or invite. Account changes go through a signed-in admin's
--     session (RLS + guards) or the Auth server.
-- Policies call SECURITY DEFINER helpers (migration 3), so no policy queries its own table directly and
-- nothing recurses.

-- profiles: signed-in users read; users change only their name and language; admins also change status
-- (enforced by the guard trigger). No INSERT/DELETE: rows come from the auth trigger and accounts are
-- deactivated, not deleted.
grant select on table public.profiles to authenticated, service_role;
grant update (full_name, preferred_locale, status) on table public.profiles to authenticated;

-- user_roles: granted by insert, revoked by delete. No UPDATE.
grant select on table public.user_roles to authenticated, service_role;
grant insert (user_id, role) on table public.user_roles to authenticated;
grant delete on table public.user_roles to authenticated;

-- account_invitations: admins create (email, optional expiry) and revoke. No DELETE: kept as history.
grant select on table public.account_invitations to authenticated, service_role;
grant insert (email, expires_at) on table public.account_invitations to authenticated;
grant update (revoked_at) on table public.account_invitations to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------------------------------

-- Active teammates can see each other (needed for owner / assignee pickers). A pending or deactivated
-- user can still read their own row, so the app can show "awaiting activation" / "deactivated".
create policy "profiles_select_own_or_active_team"
  on public.profiles
  for select
  to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_active_user())
  );

create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (
    id = (select auth.uid())
    and (select private.is_active_user())
  )
  with check (
    id = (select auth.uid())
  );

create policy "profiles_update_by_admin"
  on public.profiles
  for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------------------------------
-- user_roles
-- ---------------------------------------------------------------------------------------------------

create policy "user_roles_select_own_or_active_team"
  on public.user_roles
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_active_user())
  );

-- Only admins grant roles, so nobody can promote themselves. granted_by is stamped by trigger.
create policy "user_roles_insert_by_admin"
  on public.user_roles
  for insert
  to authenticated
  with check ((select private.is_admin()));

-- Only admins revoke roles. The last-admin guard trigger still applies.
create policy "user_roles_delete_by_admin"
  on public.user_roles
  for delete
  to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------------------------------------------
-- account_invitations (admins only)
-- ---------------------------------------------------------------------------------------------------

create policy "account_invitations_select_by_admin"
  on public.account_invitations
  for select
  to authenticated
  using ((select private.is_admin()));

-- invited_by is forced to the caller by the guard trigger.
create policy "account_invitations_insert_by_admin"
  on public.account_invitations
  for insert
  to authenticated
  with check ((select private.is_admin()));

create policy "account_invitations_revoke_by_admin"
  on public.account_invitations
  for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));
