-- HouseMedia CRM — Phase 3, migration 11
-- An invitation carries the global role the admin chose. It is granted when the invitee accepts (confirms
-- their email), in the same trigger that activates the account, with the inviter as granted_by.
--
-- Every account still gets the baseline 'member' role when it is created (migration 5). Only an active
-- admin can create an invitation (RLS + guard trigger), so only an admin chooses invited_role. The column
-- is insert-only for the API: no UPDATE grant, so the role of an open invitation cannot be changed.

alter table public.account_invitations
  add column invited_role public.app_role not null default 'member';

grant insert (invited_role) on table public.account_invitations to authenticated;

-- Same as migration 5, plus the invited role. Concurrency notes from migration 5 still apply.
create or replace function private.handle_auth_user_email_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  invitation_id uuid;
  inviter uuid;
  role_to_grant public.app_role;
begin
  select i.id, i.invited_by, i.invited_role
    into invitation_id, inviter, role_to_grant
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

    insert into public.user_roles (user_id, role, granted_by)
    values (new.id, role_to_grant, inviter)
    on conflict (user_id, role) do nothing;
  end if;

  return new;
end;
$$;
