-- HouseMedia CRM — Delivery D-2: projects and tasks (design 08 rev. 4, §3.3–§3.6, §4.3, §5.1, §6)
--
--   * projects, tasks, task_links (references / drafts), task_events (append-only history and feedback)
--   * members see the tasks assigned to them, plus the project and the client's public data for those tasks
--   * status, blocker and final link change only through task actions (transaction-local action marker checked by
--     the task guard). This step adds the actions start_task and submit_task; review, approval and delivery follow
--     in D-3, which replaces the guard function.
--   * archiving / completion rules (§6): a project closes only without open tasks; a client is archived only without
--     active projects or open tasks; nothing is created under an archived client or a closed project.
-- Enums are created complete now, so D-3 adds no enum values. Nothing is deleted through the API.

create type public.project_status as enum ('active', 'on_hold', 'completed', 'cancelled');
create type public.task_kind as enum ('script', 'design', 'video', 'copy', 'other');
create type public.task_status as enum
  ('todo', 'in_progress', 'internal_review', 'changes_requested', 'client_review', 'approved', 'delivered', 'cancelled');
create type public.feedback_source as enum ('internal', 'client');
create type public.task_link_kind as enum ('reference', 'draft');
create type public.task_event_kind as enum
  ('comment', 'status_changed', 'internal_approved', 'changes_requested', 'client_approved', 'delivered',
   'delivery_link_changed', 'reopened', 'blocked', 'unblocked', 'reassigned', 'links_changed');

-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients (id) on delete restrict,
  name text not null,
  brief text,
  status public.project_status not null default 'active',
  start_date date,
  due_date date,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint projects_name_length check (char_length(btrim(name)) between 1 and 200),
  constraint projects_brief_length check (char_length(brief) <= 10000),
  constraint projects_dates_order check (due_date is null or start_date is null or due_date >= start_date)
);

create index projects_client_idx on public.projects (client_id);
create index projects_created_by_idx on public.projects (created_by);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete restrict,
  title text not null,
  kind public.task_kind not null,
  assigned_to uuid not null references public.profiles (id) on delete restrict,
  due_date date,
  brief text,
  status public.task_status not null default 'todo',
  changes_source public.feedback_source,
  blocked_reason text,
  delivery_url text,
  approved_at timestamptz,
  delivered_at timestamptz,
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint tasks_title_length check (char_length(btrim(title)) between 1 and 200),
  constraint tasks_brief_length check (char_length(brief) <= 10000),
  constraint tasks_blocked_reason_length check (char_length(btrim(blocked_reason)) between 1 and 500),
  constraint tasks_changes_source_consistent check ((changes_source is not null) = (status = 'changes_requested')),
  constraint tasks_delivered_consistent check (status <> 'delivered' or (delivery_url is not null and delivered_at is not null)),
  constraint tasks_approved_consistent check (status not in ('approved', 'delivered') or approved_at is not null),
  constraint tasks_delivery_url_format check (
    delivery_url is null or (delivery_url ~ '^https?://[^\s]+$' and char_length(delivery_url) <= 2000)
  )
);

create index tasks_assignee_idx on public.tasks (assigned_to, status);
create index tasks_project_idx on public.tasks (project_id, status);
create index tasks_created_by_idx on public.tasks (created_by);

create table public.task_links (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks (id) on delete restrict,
  kind public.task_link_kind not null,
  label text,
  url text not null,
  added_by uuid not null references public.profiles (id) on delete restrict,
  added_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.profiles (id) on delete restrict,

  constraint task_links_label_length check (char_length(label) <= 200),
  constraint task_links_url_format check (url ~ '^https?://[^\s]+$' and char_length(url) <= 2000),
  constraint task_links_removed_consistent check ((removed_at is null) = (removed_by is null))
);

create index task_links_task_idx on public.task_links (task_id);

create table public.task_events (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks (id) on delete restrict,
  actor_id uuid references public.profiles (id) on delete restrict,
  kind public.task_event_kind not null,
  body text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now(),

  constraint task_events_body_length check (char_length(body) <= 5000),
  constraint task_events_comment_has_body check (kind <> 'comment' or char_length(btrim(body)) > 0)
);

create index task_events_task_idx on public.task_events (task_id, created_at);

revoke all on table public.projects, public.tasks, public.task_links, public.task_events
  from public, anon, authenticated, service_role;
alter table public.projects enable row level security;
alter table public.tasks enable row level security;
alter table public.task_links enable row level security;
alter table public.task_events enable row level security;

-- ---------------------------------------------------------------------------------------------------
-- Access helpers (SECURITY DEFINER, yes/no answers)
-- ---------------------------------------------------------------------------------------------------

create function private.can_access_task(target_task uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_delivery_manager()
    or (private.is_active_user()
        and exists (select 1 from public.tasks t where t.id = target_task and t.assigned_to = (select auth.uid())));
$$;

create function private.can_access_project(target_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_delivery_manager()
    or (private.is_active_user()
        and exists (select 1 from public.tasks t where t.project_id = target_project and t.assigned_to = (select auth.uid())));
$$;

create function private.can_access_client(target_client uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_delivery_manager()
    or (private.is_active_user()
        and exists (
          select 1 from public.tasks t join public.projects p on p.id = t.project_id
          where p.client_id = target_client and t.assigned_to = (select auth.uid())
        ));
$$;

-- The task's owner (assignee) acting on it — the only non-manager allowed to run task actions.
create function private.is_task_owner(target_task uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_active_user()
    and exists (select 1 from public.tasks t where t.id = target_task and t.assigned_to = (select auth.uid()));
$$;

-- ---------------------------------------------------------------------------------------------------
-- Clients: archive rules (replaces the D-1 guard; adds the §6 conditions)
-- ---------------------------------------------------------------------------------------------------

create or replace function private.guard_client_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  open_projects integer;
  open_tasks integer;
begin
  if new.id is distinct from old.id
     or new.source_lead_id is distinct from old.source_lead_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'This client field cannot be changed' using errcode = '42501';
  end if;

  if old.archived_at is not null and new.archived_at is not null
     and (new.name, new.city, new.country_code, new.website, new.status)
         is distinct from (old.name, old.city, old.country_code, old.website, old.status) then
    raise exception 'An archived client cannot be edited; restore it first' using errcode = '42501';
  end if;

  if (new.archived_at is null) <> (old.archived_at is null) then
    if new.archived_at is not null then
      select count(*) into open_projects from public.projects p
      where p.client_id = old.id and p.status in ('active', 'on_hold');
      select count(*) into open_tasks from public.tasks t join public.projects p on p.id = t.project_id
      where p.client_id = old.id and t.status not in ('delivered', 'cancelled');
      if open_projects > 0 or open_tasks > 0 then
        raise exception 'This client still has % open project(s) and % open task(s); close them before archiving', open_projects, open_tasks
          using errcode = '23514';
      end if;
      new.archived_at := now();
      new.archived_by := caller;
    else
      new.archived_by := null;
    end if;
  else
    new.archived_at := old.archived_at;
    new.archived_by := old.archived_by;
  end if;

  new.name := btrim(new.name);
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Projects: guards
-- ---------------------------------------------------------------------------------------------------

create function private.guard_project_write()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  open_tasks integer;
begin
  if tg_op = 'INSERT' then
    if not private.is_trusted_session() then
      new.created_by := (select auth.uid());
    end if;
    new.created_at := now();
    if exists (select 1 from public.clients c where c.id = new.client_id and c.archived_at is not null) then
      raise exception 'The client is archived; restore it before adding projects' using errcode = '23514';
    end if;
  else
    if new.id is distinct from old.id or new.client_id is distinct from old.client_id
       or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at then
      raise exception 'This project field cannot be changed' using errcode = '42501';
    end if;
    if new.status in ('completed', 'cancelled') and new.status is distinct from old.status then
      select count(*) into open_tasks from public.tasks t
      where t.project_id = old.id and t.status not in ('delivered', 'cancelled');
      if open_tasks > 0 then
        raise exception 'This project still has % open task(s); deliver or cancel them first', open_tasks using errcode = '23514';
      end if;
    end if;
  end if;
  new.name := btrim(new.name);
  new.updated_at := now();
  return new;
end;
$$;

create trigger projects_guard_write
  before insert or update on public.projects
  for each row execute function private.guard_project_write();

-- ---------------------------------------------------------------------------------------------------
-- Tasks: guards and history
-- ---------------------------------------------------------------------------------------------------

create function private.guard_task_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.is_trusted_session() then
    new.created_by := (select auth.uid());
  end if;
  new.created_at := now();
  new.updated_at := now();
  new.status := 'todo';
  new.changes_source := null;
  new.blocked_reason := null;
  new.delivery_url := null;
  new.approved_at := null;
  new.delivered_at := null;
  new.title := btrim(new.title);

  if not exists (select 1 from public.profiles p where p.id = new.assigned_to and p.status = 'active') then
    raise exception 'Tasks can only be assigned to active team members' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.projects p join public.clients c on c.id = p.client_id
    where p.id = new.project_id and (p.status in ('completed', 'cancelled') or c.archived_at is not null)
  ) then
    raise exception 'Tasks cannot be added to a closed project or an archived client' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger tasks_guard_insert
  before insert on public.tasks
  for each row execute function private.guard_task_insert();

-- Task actions set housemedia.task_action (and housemedia.task_note) for the duration of one update. Without a
-- matching action, status, blocked_reason and delivery_url cannot change. D-2 defines `start` and `submit`;
-- D-3 replaces this function with the full transition table.
create function private.guard_task_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  trusted constant boolean := private.is_trusted_session();
  manager constant boolean := private.is_delivery_manager();
  owner constant boolean := old.assigned_to = (select auth.uid()) and private.is_active_user();
  action text := nullif(current_setting('housemedia.task_action', true), '');
begin
  if new.id is distinct from old.id or new.project_id is distinct from old.project_id
     or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
     or new.approved_at is distinct from old.approved_at or new.delivered_at is distinct from old.delivered_at
     or new.changes_source is distinct from old.changes_source then
    raise exception 'This task field cannot be changed' using errcode = '42501';
  end if;

  -- Details: managers only, never through a task action.
  if (new.title, new.kind, new.assigned_to, new.due_date, new.brief)
     is distinct from (old.title, old.kind, old.assigned_to, old.due_date, old.brief) then
    if not trusted and (not manager or action is not null) then
      raise exception 'Only administrators can edit or reassign tasks' using errcode = '42501';
    end if;
    if new.assigned_to is distinct from old.assigned_to
       and not exists (select 1 from public.profiles p where p.id = new.assigned_to and p.status = 'active') then
      raise exception 'Tasks can only be assigned to active team members' using errcode = '23514';
    end if;
  end if;

  -- Status, blocker and final link: only through a task action.
  if (new.status, new.blocked_reason, new.delivery_url) is distinct from (old.status, old.blocked_reason, old.delivery_url) then
    if action is null then
      raise exception 'Use the task actions to change the status, blocker or final link' using errcode = '42501';
    end if;
    if (new.blocked_reason, new.delivery_url) is distinct from (old.blocked_reason, old.delivery_url) then
      raise exception 'This change is not available yet' using errcode = '42501';
    end if;
    if not (manager or owner) then
      raise exception 'Only the task owner or an administrator can do this' using errcode = '42501';
    end if;
    if not ((action = 'start' and old.status = 'todo' and new.status = 'in_progress')
         or (action = 'submit' and old.status = 'in_progress' and new.status = 'internal_review')) then
      raise exception 'This status change is not allowed' using errcode = '23514';
    end if;
  end if;

  new.title := btrim(new.title);
  new.updated_at := now();
  return new;
end;
$$;

create trigger tasks_guard_update
  before update on public.tasks
  for each row execute function private.guard_task_update();

-- One event per change, in the same statement as the change (atomic with it).
create function private.record_task_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  note text := nullif(btrim(current_setting('housemedia.task_note', true)), '');
begin
  if new.assigned_to is distinct from old.assigned_to then
    insert into public.task_events (task_id, actor_id, kind, details)
    values (new.id, actor, 'reassigned', jsonb_build_object('from', old.assigned_to, 'to', new.assigned_to));
  end if;
  if new.status is distinct from old.status then
    insert into public.task_events (task_id, actor_id, kind, body, details)
    values (new.id, actor, 'status_changed', note, jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  return new;
end;
$$;

create trigger tasks_record_changes
  after update on public.tasks
  for each row execute function private.record_task_changes();

-- ---------------------------------------------------------------------------------------------------
-- Links and events: guards and history
-- ---------------------------------------------------------------------------------------------------

create function private.guard_task_link()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if not private.is_trusted_session() then
      new.added_by := (select auth.uid());
    end if;
    new.added_at := now();
    new.removed_at := null;
    new.removed_by := null;
    new.label := nullif(btrim(new.label), '');
    if not (private.is_delivery_manager() or private.is_task_owner(new.task_id) or private.is_trusted_session()) then
      raise exception 'Only the task owner or an administrator can add links' using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE: the only change is a one-time soft removal.
  if (new.id, new.task_id, new.kind, new.label, new.url, new.added_by, new.added_at)
     is distinct from (old.id, old.task_id, old.kind, old.label, old.url, old.added_by, old.added_at) then
    raise exception 'Links cannot be edited; remove the link and add a new one' using errcode = '42501';
  end if;
  if old.removed_at is not null then
    raise exception 'This link was already removed' using errcode = '42501';
  end if;
  if new.removed_at is null then
    return old;
  end if;
  if not (private.is_delivery_manager() or private.is_task_owner(old.task_id) or private.is_trusted_session()) then
    raise exception 'Only the task owner or an administrator can remove links' using errcode = '42501';
  end if;
  new.removed_at := now();
  new.removed_by := (select auth.uid());
  return new;
end;
$$;

create trigger task_links_guard
  before insert or update on public.task_links
  for each row execute function private.guard_task_link();

create function private.record_task_link_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or (old.removed_at is null and new.removed_at is not null) then
    insert into public.task_events (task_id, actor_id, kind, details)
    values (new.task_id, (select auth.uid()), 'links_changed',
            jsonb_build_object('action', case when tg_op = 'INSERT' then 'added' else 'removed' end,
                               'kind', new.kind, 'url', new.url));
  end if;
  return new;
end;
$$;

create trigger task_links_record_changes
  after insert or update on public.task_links
  for each row execute function private.record_task_link_changes();

create function private.guard_task_comment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Clients insert only comments (policy + column grants); other kinds come from SECURITY DEFINER triggers.
  if new.kind = 'comment' then
    new.actor_id := (select auth.uid());
    new.created_at := now();
    new.details := '{}';
    new.body := btrim(new.body);
  end if;
  return new;
end;
$$;

create trigger task_events_guard
  before insert on public.task_events
  for each row execute function private.guard_task_comment();

create trigger projects_prevent_truncate before truncate on public.projects
  for each statement execute function private.prevent_truncate();
create trigger tasks_prevent_truncate before truncate on public.tasks
  for each statement execute function private.prevent_truncate();
create trigger task_links_prevent_truncate before truncate on public.task_links
  for each statement execute function private.prevent_truncate();
create trigger task_events_prevent_truncate before truncate on public.task_events
  for each statement execute function private.prevent_truncate();

-- ---------------------------------------------------------------------------------------------------
-- Task actions (SECURITY INVOKER: RLS and the guard apply)
-- ---------------------------------------------------------------------------------------------------

create function private.run_task_action(target_task uuid, action_name text, new_status public.task_status, note text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if char_length(note) > 5000 then
    raise exception 'The note is too long' using errcode = '22001';
  end if;
  perform set_config('housemedia.task_action', action_name, true);
  perform set_config('housemedia.task_note', coalesce(note, ''), true);

  update public.tasks set status = new_status where id = target_task;
  if not found then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;

  perform set_config('housemedia.task_action', '', true);
  perform set_config('housemedia.task_note', '', true);
end;
$$;

create function public.start_task(task uuid)
returns void
language sql
set search_path = ''
as $$
  select private.run_task_action(task, 'start', 'in_progress', null);
$$;

create function public.submit_task(task uuid, note text default null)
returns void
language sql
set search_path = ''
as $$
  select private.run_task_action(task, 'submit', 'internal_review', note);
$$;

-- ---------------------------------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------------------------------

revoke execute on function
  private.can_access_task(uuid),
  private.can_access_project(uuid),
  private.can_access_client(uuid),
  private.is_task_owner(uuid),
  private.guard_project_write(),
  private.guard_task_insert(),
  private.guard_task_update(),
  private.record_task_changes(),
  private.guard_task_link(),
  private.record_task_link_changes(),
  private.guard_task_comment(),
  private.run_task_action(uuid, text, public.task_status, text),
  public.start_task(uuid),
  public.submit_task(uuid, text)
from public, anon, authenticated, service_role;

grant execute on function
  private.can_access_task(uuid),
  private.can_access_project(uuid),
  private.can_access_client(uuid),
  private.is_task_owner(uuid),
  private.run_task_action(uuid, text, public.task_status, text)
to authenticated;

grant execute on function public.start_task(uuid), public.submit_task(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Table privileges and policies
-- ---------------------------------------------------------------------------------------------------

grant select on table public.projects to authenticated, service_role;
grant insert (client_id, name, brief, status, start_date, due_date) on table public.projects to authenticated;
grant update (name, brief, status, start_date, due_date) on table public.projects to authenticated;

grant select on table public.tasks to authenticated, service_role;
grant insert (project_id, title, kind, assigned_to, due_date, brief) on table public.tasks to authenticated;
grant update (title, kind, assigned_to, due_date, brief, status, blocked_reason, delivery_url) on table public.tasks to authenticated;

grant select on table public.task_links to authenticated, service_role;
grant insert (task_id, kind, label, url) on table public.task_links to authenticated;
grant update (removed_at) on table public.task_links to authenticated;

grant select on table public.task_events to authenticated, service_role;
grant insert (task_id, kind, body) on table public.task_events to authenticated;

-- Members see the clients of their tasks (public columns only: contact data is in client_private).
create policy "clients_select_assignee"
  on public.clients for select to authenticated
  using (private.can_access_client(id));

create policy "projects_select_accessible"
  on public.projects for select to authenticated
  using (private.can_access_project(id));
create policy "projects_insert_manager"
  on public.projects for insert to authenticated
  with check ((select private.is_delivery_manager()));
create policy "projects_update_manager"
  on public.projects for update to authenticated
  using ((select private.is_delivery_manager()))
  with check ((select private.is_delivery_manager()));

create policy "tasks_select_accessible"
  on public.tasks for select to authenticated
  using (private.can_access_task(id));
create policy "tasks_insert_manager"
  on public.tasks for insert to authenticated
  with check ((select private.is_delivery_manager()));
-- Owners pass this policy for their own task; the guard limits what they may change.
create policy "tasks_update_owner_or_manager"
  on public.tasks for update to authenticated
  using ((select private.is_delivery_manager()) or (assigned_to = (select auth.uid()) and (select private.is_active_user())))
  with check ((select private.is_delivery_manager()) or (assigned_to = (select auth.uid()) and (select private.is_active_user())));

create policy "task_links_select_accessible"
  on public.task_links for select to authenticated
  using (private.can_access_task(task_id));
create policy "task_links_insert_owner_or_manager"
  on public.task_links for insert to authenticated
  with check ((select private.is_delivery_manager()) or private.is_task_owner(task_id));
create policy "task_links_update_owner_or_manager"
  on public.task_links for update to authenticated
  using ((select private.is_delivery_manager()) or private.is_task_owner(task_id))
  with check ((select private.is_delivery_manager()) or private.is_task_owner(task_id));

create policy "task_events_select_accessible"
  on public.task_events for select to authenticated
  using (private.can_access_task(task_id));
create policy "task_events_insert_comments"
  on public.task_events for insert to authenticated
  with check (kind = 'comment' and ((select private.is_delivery_manager()) or private.is_task_owner(task_id)));
