-- HouseMedia CRM — Phase 2a hardening, migration 9
-- Pending accounts are visible only to their owner and to admins.
--
-- Before: any active user could read every profile, including pending ones (accounts that are not team
-- members yet, e.g. created without an invitation or not activated by an admin).
-- After:
--   * everyone reads their own profile (pending and deactivated users included);
--   * admins read every profile;
--   * other active users read active and deactivated profiles: deactivated teammates stay visible
--     because records keep referring to them (who created / owns what).
-- user_roles visibility is unchanged.

drop policy "profiles_select_own_or_active_team" on public.profiles;

create policy "profiles_select_own_admin_or_team"
  on public.profiles
  for select
  to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_admin())
    or ((select private.is_active_user()) and status <> 'pending')
  );
