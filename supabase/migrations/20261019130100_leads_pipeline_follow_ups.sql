-- HouseMedia CRM — Phase 3, migration 12
-- Leads, collaborators, stage history, activity timeline and follow-ups.
--
-- Access model (enforced here; the UI only mirrors it):
--   * Lead managers = active admins and strategists. They see and manage every lead.
--   * Everyone else (project_manager, member) sees a lead only as its owner or a collaborator.
--     Sourcing a lead (sourced_by) or having created it (created_by) grants nothing by itself.
--   * created_by is stamped from the session. sourced_by is set once at creation (only managers may credit
--     someone else) and never changes. owner_id is changed only by managers.
--   * Archive / restore: managers and the owner. Leads are never deleted through the API.
--   * Contract confirmation: admins only, on a won lead. It records the confirmation; nothing else is created.
--   * Follow-ups: anyone who can see the lead may add one, assigned to any user who can also see that lead.
--     The assignee may change its status. Other fields and reassignment: managers, project managers with
--     access to the lead, the lead owner and the follow-up's creator. Follow-ups are cancelled, not deleted.
--   * Stage history and activity are written by triggers, never by the client.
-- No financial data is stored yet (financial information will be admin-only).

create extension if not exists pg_trgm with schema extensions;

create type public.lead_stage as enum
  ('new', 'contacted', 'interested', 'meeting', 'proposal', 'negotiation', 'won', 'lost');
create type public.lead_source as enum
  ('referral', 'instagram', 'x', 'linkedin', 'tiktok', 'snapchat', 'website', 'google_maps',
   'cold_outreach', 'event', 'other');
create type public.lead_service as enum
  ('social_media_management', 'content_creation', 'photography_video', 'paid_advertising', 'branding',
   'website', 'marketing_audit');
create type public.follow_up_type as enum ('call', 'email', 'meeting', 'message', 'other');
create type public.follow_up_status as enum ('pending', 'in_progress', 'completed', 'cancelled');
create type public.follow_up_priority as enum ('low', 'normal', 'high');
create type public.lead_activity_kind as enum
  ('created', 'note', 'stage_changed', 'owner_changed', 'archived', 'restored', 'follow_up_completed',
   'contract_confirmed');

-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  company_name text not null,
  contact_name text,
  email text,
  phone text,
  country_code text,
  city text,
  website text,
  instagram_url text,
  tiktok_url text,
  snapchat_url text,
  x_url text,
  linkedin_url text,
  source public.lead_source,
  services public.lead_service[] not null default '{}',
  notes text,
  stage public.lead_stage not null default 'new',
  lost_reason text,
  owner_id uuid not null references public.profiles (id) on delete restrict,
  sourced_by uuid references public.profiles (id) on delete restrict,
  created_by uuid not null references public.profiles (id) on delete restrict,
  contract_confirmed_at timestamptz,
  contract_confirmed_by uuid references public.profiles (id) on delete restrict,
  archived_at timestamptz,
  archived_by uuid references public.profiles (id) on delete restrict,
  last_activity_at timestamptz not null default now(),
  next_follow_up_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search_text text generated always as (
    lower(
      coalesce(company_name, '') || ' ' || coalesce(contact_name, '') || ' ' || coalesce(email, '') || ' ' ||
      coalesce(phone, '') || ' ' || coalesce(city, '') || ' ' || coalesce(country_code, '')
    )
  ) stored,

  constraint leads_company_name_length check (char_length(btrim(company_name)) between 1 and 200),
  constraint leads_contact_name_length check (char_length(contact_name) <= 200),
  constraint leads_email_format check (email is null or (char_length(email) <= 320 and email like '%_@_%')),
  constraint leads_phone_length check (char_length(phone) <= 40),
  constraint leads_country_code_format check (country_code ~ '^[A-Z]{2}$'),
  constraint leads_city_length check (char_length(city) <= 100),
  constraint leads_urls_length check (
    char_length(website) <= 500 and char_length(instagram_url) <= 500 and char_length(tiktok_url) <= 500
    and char_length(snapchat_url) <= 500 and char_length(x_url) <= 500 and char_length(linkedin_url) <= 500
  ),
  constraint leads_notes_length check (char_length(notes) <= 5000),
  constraint leads_lost_reason check (lost_reason is null or (stage = 'lost' and char_length(lost_reason) <= 1000)),
  constraint leads_contract_requires_won check (contract_confirmed_at is null or stage = 'won'),
  constraint leads_contract_consistent check (contract_confirmed_by is null or contract_confirmed_at is not null),
  constraint leads_archive_consistent check (archived_by is null or archived_at is not null)
);

comment on table public.leads is 'Real estate offices / brokers. owner_id, sourced_by and created_by are independent.';

create index leads_owner_idx on public.leads (owner_id);
create index leads_stage_idx on public.leads (stage) where archived_at is null;
create index leads_created_at_idx on public.leads (created_at desc);
create index leads_updated_at_idx on public.leads (updated_at desc);
create index leads_next_follow_up_idx on public.leads (next_follow_up_at) where next_follow_up_at is not null;
create index leads_search_idx on public.leads using gin (search_text extensions.gin_trgm_ops);
create index leads_sourced_by_idx on public.leads (sourced_by) where sourced_by is not null;
create index leads_created_by_idx on public.leads (created_by);

create table public.lead_collaborators (
  lead_id uuid not null references public.leads (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete restrict,
  added_by uuid references public.profiles (id) on delete restrict,
  added_at timestamptz not null default now(),
  primary key (lead_id, user_id)
);

create index lead_collaborators_user_idx on public.lead_collaborators (user_id);

create table public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  title text not null,
  description text,
  type public.follow_up_type not null default 'call',
  due_at timestamptz not null,
  assigned_to uuid not null references public.profiles (id) on delete restrict,
  priority public.follow_up_priority not null default 'normal',
  status public.follow_up_status not null default 'pending',
  completed_at timestamptz,
  completed_by uuid references public.profiles (id) on delete restrict,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint follow_ups_title_length check (char_length(btrim(title)) between 1 and 200),
  constraint follow_ups_description_length check (char_length(description) <= 5000),
  constraint follow_ups_completion_consistent check ((status = 'completed') = (completed_at is not null))
);

create index follow_ups_assignee_idx on public.follow_ups (assigned_to, status, due_at);
create index follow_ups_lead_idx on public.follow_ups (lead_id, due_at);
create index follow_ups_open_due_idx on public.follow_ups (due_at) where status in ('pending', 'in_progress');
create index follow_ups_created_by_idx on public.follow_ups (created_by);

create table public.lead_stage_history (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.leads (id) on delete cascade,
  from_stage public.lead_stage,
  to_stage public.lead_stage not null,
  changed_by uuid references public.profiles (id) on delete restrict,
  changed_at timestamptz not null default now(),
  note text,
  constraint lead_stage_history_note_length check (char_length(note) <= 1000)
);

create index lead_stage_history_lead_idx on public.lead_stage_history (lead_id, changed_at desc);

create table public.lead_activities (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.leads (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete restrict,
  kind public.lead_activity_kind not null,
  body text,
  details jsonb not null default '{}',
  follow_up_id uuid references public.follow_ups (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint lead_activities_body_length check (char_length(body) <= 5000),
  constraint lead_activities_note_has_body check (kind <> 'note' or char_length(btrim(body)) > 0)
);

create index lead_activities_lead_idx on public.lead_activities (lead_id, created_at desc);
create index lead_activities_recent_idx on public.lead_activities (created_at desc);
-- A follow-up is logged as completed once, however often it is reopened and completed again.
create unique index lead_activities_follow_up_completed_once
  on public.lead_activities (follow_up_id) where kind = 'follow_up_completed';

-- Lock everything down first; grants at the end give back exactly what the policies are for.
revoke all on table public.leads, public.lead_collaborators, public.follow_ups, public.lead_stage_history,
  public.lead_activities from public, anon, authenticated, service_role;

alter table public.leads enable row level security;
alter table public.lead_collaborators enable row level security;
alter table public.follow_ups enable row level security;
alter table public.lead_stage_history enable row level security;
alter table public.lead_activities enable row level security;

-- ---------------------------------------------------------------------------------------------------
-- Authorization helpers (SECURITY DEFINER: they read tables the caller may not see; yes/no answers only)
-- ---------------------------------------------------------------------------------------------------

create function private.is_lead_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('admin') or private.has_role('strategist');
$$;

-- The caller can see the lead: a manager, or an active owner / collaborator.
create function private.can_access_lead(target_lead uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_lead_manager()
    or (
      private.is_active_user()
      and exists (
        select 1 from public.leads l
        where l.id = target_lead
          and (
            l.owner_id = (select auth.uid())
            or exists (
              select 1 from public.lead_collaborators c
              where c.lead_id = l.id and c.user_id = (select auth.uid())
            )
          )
      )
    );
$$;

-- The same question for another user (assignees, collaborators).
create function private.user_can_access_lead(target_user uuid, target_lead uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = target_user and p.status = 'active')
    and (
      exists (
        select 1 from public.user_roles r
        where r.user_id = target_user and r.role in ('admin', 'strategist')
      )
      or exists (
        select 1 from public.leads l
        where l.id = target_lead
          and (
            l.owner_id = target_user
            or exists (select 1 from public.lead_collaborators c where c.lead_id = l.id and c.user_id = target_user)
          )
      )
    );
$$;

create function private.is_lead_owner(target_lead uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active_user()
    and exists (select 1 from public.leads l where l.id = target_lead and l.owner_id = (select auth.uid()));
$$;

create function private.user_is_active(target_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = target_user and p.status = 'active');
$$;

-- May the caller edit / reassign this follow-up (beyond its status)?
create function private.can_manage_follow_up(target_lead uuid, follow_up_creator uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_lead_manager()
    or (private.can_access_lead(target_lead)
        and (private.has_role('project_manager')
             or private.is_lead_owner(target_lead)
             or follow_up_creator = (select auth.uid())));
$$;

-- ---------------------------------------------------------------------------------------------------
-- Guards (SECURITY INVOKER; checks that RLS cannot express)
-- ---------------------------------------------------------------------------------------------------

create function private.guard_lead_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  new.created_at := now();
  new.updated_at := now();
  new.last_activity_at := now();
  new.next_follow_up_at := null;
  new.archived_at := null;
  new.archived_by := null;
  new.contract_confirmed_at := null;
  new.contract_confirmed_by := null;
  new.company_name := btrim(new.company_name);
  new.email := nullif(lower(btrim(new.email)), '');

  if not private.is_trusted_session() then
    new.created_by := caller;
    new.owner_id := coalesce(new.owner_id, caller);
    new.sourced_by := coalesce(new.sourced_by, caller);

    if not private.is_lead_manager() then
      if new.owner_id is distinct from caller then
        raise exception 'Only admins and strategists can assign a lead to someone else' using errcode = '42501';
      end if;
      if new.sourced_by is distinct from caller then
        raise exception 'Only admins and strategists can credit a lead to someone else' using errcode = '42501';
      end if;
    end if;
  end if;

  if not private.user_is_active(new.owner_id) then
    raise exception 'The lead owner must be an active team member' using errcode = '23514';
  end if;

  if new.stage <> 'lost' then
    new.lost_reason := null;
  end if;

  return new;
end;
$$;

create trigger leads_guard_insert
  before insert on public.leads
  for each row execute function private.guard_lead_insert();

create function private.guard_lead_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  trusted constant boolean := private.is_trusted_session();
  caller uuid := (select auth.uid());
begin
  if new.id is distinct from old.id
     or new.created_by is distinct from old.created_by
     or new.sourced_by is distinct from old.sourced_by
     or new.created_at is distinct from old.created_at then
    raise exception 'This lead field cannot be changed' using errcode = '42501';
  end if;

  new.company_name := btrim(new.company_name);
  new.email := nullif(lower(btrim(new.email)), '');

  if not trusted then
    if new.owner_id is distinct from old.owner_id and not private.is_lead_manager() then
      raise exception 'Only admins and strategists can change the lead owner' using errcode = '42501';
    end if;

    if (new.archived_at is null) <> (old.archived_at is null)
       and not (private.is_lead_manager() or old.owner_id = caller) then
      raise exception 'Only the lead owner, admins and strategists can archive or restore a lead' using errcode = '42501';
    end if;

    if new.contract_confirmed_at is distinct from old.contract_confirmed_at then
      if not private.is_admin() then
        raise exception 'Only administrators can confirm a contract' using errcode = '42501';
      end if;
      if old.contract_confirmed_at is not null then
        raise exception 'A confirmed contract cannot be changed' using errcode = '42501';
      end if;
      if new.stage <> 'won' then
        raise exception 'Only a won lead can have its contract confirmed' using errcode = '23514';
      end if;
    end if;

    if new.stage is distinct from old.stage then
      if old.contract_confirmed_at is not null then
        raise exception 'The stage of a lead with a confirmed contract cannot change' using errcode = '42501';
      end if;
      if old.stage in ('won', 'lost') and not private.is_lead_manager() then
        raise exception 'Only admins and strategists can reopen a won or lost lead' using errcode = '42501';
      end if;
    end if;
  end if;

  if new.owner_id is distinct from old.owner_id and not private.user_is_active(new.owner_id) then
    raise exception 'The lead owner must be an active team member' using errcode = '23514';
  end if;

  -- Derived fields: who archived / confirmed is the caller, never request data.
  if (new.archived_at is null) <> (old.archived_at is null) then
    if new.archived_at is not null then
      new.archived_at := now();
      new.archived_by := caller;
    else
      new.archived_by := null;
    end if;
  else
    new.archived_at := old.archived_at;
    new.archived_by := old.archived_by;
  end if;

  if new.contract_confirmed_at is distinct from old.contract_confirmed_at and new.contract_confirmed_at is not null then
    new.contract_confirmed_at := now();
    new.contract_confirmed_by := caller;
  elsif not trusted then
    new.contract_confirmed_by := old.contract_confirmed_by;
  end if;

  if new.stage <> 'lost' then
    new.lost_reason := null;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger leads_guard_update
  before update on public.leads
  for each row execute function private.guard_lead_update();

create trigger leads_prevent_truncate
  before truncate on public.leads
  for each statement execute function private.prevent_truncate();

create function private.guard_lead_collaborator()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_trusted_session() then
    new.added_by := (select auth.uid());
  end if;
  new.added_at := now();

  if not private.user_is_active(new.user_id) then
    raise exception 'Collaborators must be active team members' using errcode = '23514';
  end if;
  if exists (select 1 from public.leads l where l.id = new.lead_id and l.owner_id = new.user_id) then
    raise exception 'The lead owner is already responsible for this lead' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger lead_collaborators_guard
  before insert on public.lead_collaborators
  for each row execute function private.guard_lead_collaborator();

create function private.guard_follow_up()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  trusted constant boolean := private.is_trusted_session();
  caller uuid := (select auth.uid());
begin
  new.title := btrim(new.title);

  if tg_op = 'INSERT' then
    new.created_at := now();
    if not trusted then
      new.created_by := caller;
      new.assigned_to := coalesce(new.assigned_to, caller);
    end if;
  else
    if new.id is distinct from old.id
       or new.lead_id is distinct from old.lead_id
       or new.created_by is distinct from old.created_by
       or new.created_at is distinct from old.created_at then
      raise exception 'This follow-up field cannot be changed' using errcode = '42501';
    end if;

    if not trusted and not private.can_manage_follow_up(old.lead_id, old.created_by) then
      -- Only the assignee may act, and only on the status.
      if old.assigned_to is distinct from caller then
        raise exception 'Only the assignee or a manager of this lead can update this follow-up' using errcode = '42501';
      end if;
      if new.title is distinct from old.title
         or new.description is distinct from old.description
         or new.type is distinct from old.type
         or new.due_at is distinct from old.due_at
         or new.assigned_to is distinct from old.assigned_to
         or new.priority is distinct from old.priority then
        raise exception 'You can only change the status of a follow-up assigned to you' using errcode = '42501';
      end if;
    end if;
  end if;

  if (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to)
     and not private.user_can_access_lead(new.assigned_to, new.lead_id) then
    raise exception 'The assignee does not have access to this lead' using errcode = '23514';
  end if;

  if new.status = 'completed' and (tg_op = 'INSERT' or old.status <> 'completed') then
    new.completed_at := now();
    new.completed_by := caller;
  elsif new.status <> 'completed' then
    new.completed_at := null;
    new.completed_by := null;
  else
    new.completed_at := old.completed_at;
    new.completed_by := old.completed_by;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger follow_ups_guard
  before insert or update on public.follow_ups
  for each row execute function private.guard_follow_up();

create trigger follow_ups_prevent_truncate
  before truncate on public.follow_ups
  for each statement execute function private.prevent_truncate();

create function private.guard_lead_note()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Clients can insert only lead_id, kind and body (column grants), and only notes (policy). Notes are
  -- stamped here; the other kinds come from the triggers below, which set their own fields.
  if new.kind = 'note' then
    new.actor_id := (select auth.uid());
    new.created_at := now();
    new.body := btrim(new.body);
  end if;
  return new;
end;
$$;

create trigger lead_activities_guard
  before insert on public.lead_activities
  for each row execute function private.guard_lead_note();

-- ---------------------------------------------------------------------------------------------------
-- History, activity and derived fields (SECURITY DEFINER: written by the database, not the client)
-- ---------------------------------------------------------------------------------------------------

create function private.record_lead_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  stage_note text := nullif(btrim(current_setting('housemedia.stage_note', true)), '');
begin
  if tg_op = 'INSERT' then
    insert into public.lead_stage_history (lead_id, from_stage, to_stage, changed_by, note)
    values (new.id, null, new.stage, actor, left(coalesce(stage_note, new.lost_reason), 1000));
    insert into public.lead_activities (lead_id, actor_id, kind, details)
    values (new.id, actor, 'created', jsonb_build_object('stage', new.stage));
    return new;
  end if;

  if new.stage is distinct from old.stage then
    insert into public.lead_stage_history (lead_id, from_stage, to_stage, changed_by, note)
    values (new.id, old.stage, new.stage, actor, left(coalesce(stage_note, new.lost_reason), 1000));
    insert into public.lead_activities (lead_id, actor_id, kind, body, details)
    values (new.id, actor, 'stage_changed', left(coalesce(stage_note, new.lost_reason), 1000),
            jsonb_build_object('from', old.stage, 'to', new.stage));
  end if;

  if new.owner_id is distinct from old.owner_id then
    insert into public.lead_activities (lead_id, actor_id, kind, details)
    values (new.id, actor, 'owner_changed', jsonb_build_object('from', old.owner_id, 'to', new.owner_id));
  end if;

  if (new.archived_at is null) <> (old.archived_at is null) then
    insert into public.lead_activities (lead_id, actor_id, kind)
    values (new.id, actor, case when new.archived_at is null then 'restored' else 'archived' end::public.lead_activity_kind);
  end if;

  if new.contract_confirmed_at is not null and old.contract_confirmed_at is null then
    insert into public.lead_activities (lead_id, actor_id, kind)
    values (new.id, actor, 'contract_confirmed');
  end if;

  return new;
end;
$$;

create trigger leads_record_changes
  after insert or update on public.leads
  for each row execute function private.record_lead_changes();

-- Any activity counts as the lead's latest activity.
create function private.touch_lead_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.leads
  set last_activity_at = new.created_at
  where id = new.lead_id
    and last_activity_at < new.created_at;
  return new;
end;
$$;

create trigger lead_activities_touch_lead
  after insert on public.lead_activities
  for each row execute function private.touch_lead_activity();

-- leads.next_follow_up_at = the earliest open follow-up; completed follow-ups go on the timeline once.
create function private.sync_follow_up()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.leads l
  set next_follow_up_at = (
    select min(f.due_at) from public.follow_ups f
    where f.lead_id = l.id and f.status in ('pending', 'in_progress')
  )
  where l.id = new.lead_id;

  if new.status = 'completed' and (tg_op = 'INSERT' or old.status <> 'completed') then
    insert into public.lead_activities (lead_id, actor_id, kind, body, follow_up_id, details)
    values (new.lead_id, new.completed_by, 'follow_up_completed', new.title, new.id,
            jsonb_build_object('type', new.type))
    on conflict (follow_up_id) where kind = 'follow_up_completed' do nothing;
  end if;

  return new;
end;
$$;

create trigger follow_ups_sync
  after insert or update on public.follow_ups
  for each row execute function private.sync_follow_up();

-- The derived-field updates above go through guard_lead_update; they touch no guarded column.

-- ---------------------------------------------------------------------------------------------------
-- RPCs (SECURITY INVOKER: RLS and guards apply as usual)
-- ---------------------------------------------------------------------------------------------------

-- Change a lead's stage with an optional note (recorded in the stage history).
create function public.change_lead_stage(lead uuid, new_stage public.lead_stage, note text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if char_length(note) > 1000 then
    raise exception 'The note is too long' using errcode = '22001';
  end if;
  perform set_config('housemedia.stage_note', coalesce(note, ''), true);

  update public.leads
  set stage = new_stage,
      lost_reason = case when new_stage = 'lost' then nullif(btrim(note), '') end
  where id = lead;

  if not found then
    raise exception 'Lead not found' using errcode = 'P0002';
  end if;

  perform set_config('housemedia.stage_note', '', true);
end;
$$;

-- Lead counts per stage for the leads the caller can see.
create function public.lead_stage_counts(include_archived boolean default false)
returns table (stage public.lead_stage, total bigint)
language sql
stable
set search_path = ''
as $$
  select l.stage, count(*)
  from public.leads l
  where include_archived or l.archived_at is null
  group by l.stage;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------------------------------

revoke execute on function
  private.is_lead_manager(),
  private.can_access_lead(uuid),
  private.user_can_access_lead(uuid, uuid),
  private.is_lead_owner(uuid),
  private.user_is_active(uuid),
  private.can_manage_follow_up(uuid, uuid),
  private.guard_lead_insert(),
  private.guard_lead_update(),
  private.guard_lead_collaborator(),
  private.guard_follow_up(),
  private.guard_lead_note(),
  private.record_lead_changes(),
  private.touch_lead_activity(),
  private.sync_follow_up(),
  public.change_lead_stage(uuid, public.lead_stage, text),
  public.lead_stage_counts(boolean)
from public, anon, authenticated, service_role;

-- Called by policies and invoker triggers evaluated as the requesting user.
grant execute on function
  private.is_lead_manager(),
  private.can_access_lead(uuid),
  private.user_can_access_lead(uuid, uuid),
  private.is_lead_owner(uuid),
  private.user_is_active(uuid),
  private.can_manage_follow_up(uuid, uuid)
to authenticated;

grant execute on function
  public.change_lead_stage(uuid, public.lead_stage, text),
  public.lead_stage_counts(boolean)
to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Table privileges
-- ---------------------------------------------------------------------------------------------------

grant select on table public.leads to authenticated, service_role;
grant insert (company_name, contact_name, email, phone, country_code, city, website, instagram_url, tiktok_url,
              snapchat_url, x_url, linkedin_url, source, services, notes, stage, lost_reason, owner_id, sourced_by)
  on table public.leads to authenticated;
grant update (company_name, contact_name, email, phone, country_code, city, website, instagram_url, tiktok_url,
              snapchat_url, x_url, linkedin_url, source, services, notes, stage, lost_reason, owner_id,
              archived_at, contract_confirmed_at)
  on table public.leads to authenticated;

grant select on table public.lead_collaborators to authenticated, service_role;
grant insert (lead_id, user_id) on table public.lead_collaborators to authenticated;
grant delete on table public.lead_collaborators to authenticated;

grant select on table public.follow_ups to authenticated, service_role;
grant insert (lead_id, title, description, type, due_at, assigned_to, priority, status)
  on table public.follow_ups to authenticated;
grant update (title, description, type, due_at, assigned_to, priority, status)
  on table public.follow_ups to authenticated;

grant select on table public.lead_stage_history to authenticated, service_role;

grant select on table public.lead_activities to authenticated, service_role;
grant insert (lead_id, kind, body) on table public.lead_activities to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------------------------------

create policy "leads_select_accessible"
  on public.leads for select to authenticated
  using ((select private.is_lead_manager()) or private.can_access_lead(id));

-- Members create leads they own; managers may assign any owner (checked again in the guard).
create policy "leads_insert_active"
  on public.leads for insert to authenticated
  with check (
    (select private.is_active_user())
    and (owner_id = (select auth.uid()) or (select private.is_lead_manager()))
  );

create policy "leads_update_accessible"
  on public.leads for update to authenticated
  using ((select private.is_lead_manager()) or private.can_access_lead(id))
  with check ((select private.is_lead_manager()) or private.can_access_lead(id) or owner_id = (select auth.uid()));

create policy "lead_collaborators_select_accessible"
  on public.lead_collaborators for select to authenticated
  using (private.can_access_lead(lead_id));

create policy "lead_collaborators_insert_by_owner_or_manager"
  on public.lead_collaborators for insert to authenticated
  with check ((select private.is_lead_manager()) or private.is_lead_owner(lead_id));

create policy "lead_collaborators_delete_by_owner_or_manager"
  on public.lead_collaborators for delete to authenticated
  using ((select private.is_lead_manager()) or private.is_lead_owner(lead_id));

create policy "follow_ups_select_accessible"
  on public.follow_ups for select to authenticated
  using (
    private.can_access_lead(lead_id)
    or (assigned_to = (select auth.uid()) and (select private.is_active_user()))
  );

create policy "follow_ups_insert_accessible"
  on public.follow_ups for insert to authenticated
  with check (private.can_access_lead(lead_id));

create policy "follow_ups_update_accessible"
  on public.follow_ups for update to authenticated
  using (
    private.can_access_lead(lead_id)
    or (assigned_to = (select auth.uid()) and (select private.is_active_user()))
  )
  with check (
    private.can_access_lead(lead_id)
    or (assigned_to = (select auth.uid()) and (select private.is_active_user()))
  );

create policy "lead_stage_history_select_accessible"
  on public.lead_stage_history for select to authenticated
  using (private.can_access_lead(lead_id));

create policy "lead_activities_select_accessible"
  on public.lead_activities for select to authenticated
  using (private.can_access_lead(lead_id));

-- Users add notes; every other kind is written by triggers.
create policy "lead_activities_insert_notes"
  on public.lead_activities for insert to authenticated
  with check (kind = 'note' and private.can_access_lead(lead_id));
