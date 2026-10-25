-- HouseMedia CRM — Delivery D-3: review, approval and delivery (design 08 rev. 4, §4.1–§4.7, §3.6)
--
-- Replaces the D-2 task guard and history trigger with the complete transition table:
--    1 start           todo → in_progress                         owner, manager
--    2 submit          in_progress → internal_review              owner, manager
--    3 review_changes  internal_review → changes_requested        manager, feedback note (source internal)
--    4 review_send     internal_review → client_review            manager
--    5 review_approve  internal_review → approved                 manager (no client approval needed)
--    6 client_approve  client_review → approved                   manager, note: who / how the client approved
--    7 client_changes  client_review → changes_requested          manager, client's feedback (source client)
--    8 start (resume)  changes_requested → in_progress            owner, manager
--    9 deliver         approved → delivered                       manager or this task's owner, valid final URL
--   10 reopen          approved / delivered → changes_requested   manager, reason, source internal or client
--   11 cancel          any open status → cancelled                manager, reason
-- plus correct_link (delivered, final URL corrected with a reason; manager or owner) and block / unblock (owner or
-- manager, open tasks, status unchanged). One event per action, written in the same statement.

-- Transaction-local inputs set by private.perform_task_action and read by the guard and the history trigger.
create function private.task_input(name text)
returns text
language sql
stable
set search_path = ''
as $$
  select nullif(btrim(current_setting('housemedia.task_' || name, true)), '');
$$;

create or replace function private.guard_task_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  trusted constant boolean := private.is_trusted_session();
  manager constant boolean := private.is_delivery_manager();
  owner constant boolean := old.assigned_to = (select auth.uid()) and private.is_active_user();
  action constant text := private.task_input('action');
  note constant text := private.task_input('note');
  source constant text := private.task_input('source');
  url_changed constant boolean := new.delivery_url is distinct from old.delivery_url;
  blocker_changed constant boolean := new.blocked_reason is distinct from old.blocked_reason;
  status_changed constant boolean := new.status is distinct from old.status;
  open_status constant boolean := old.status not in ('delivered', 'cancelled');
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

  -- A plain detail edit (no action). An action is always checked below, even if it would change nothing.
  if action is null and not (status_changed or url_changed or blocker_changed) then
    new.title := btrim(new.title);
    new.updated_at := now();
    return new;
  end if;

  -- Status, blocker and final link: only through a task action.
  if action is null then
    raise exception 'Use the task actions to change the status, blocker or final link' using errcode = '42501';
  end if;
  if not (manager or owner) then
    raise exception 'Only the task owner or an administrator can do this' using errcode = '42501';
  end if;

  case action
    when 'start' then
      if not (old.status in ('todo', 'changes_requested') and new.status = 'in_progress' and not url_changed and not blocker_changed) then
        raise exception 'This status change is not allowed' using errcode = '23514';
      end if;
    when 'submit' then
      if not (old.status = 'in_progress' and new.status = 'internal_review' and not url_changed and not blocker_changed) then
        raise exception 'This status change is not allowed' using errcode = '23514';
      end if;
    when 'review_changes', 'review_send', 'review_approve' then
      if not manager then
        raise exception 'Only administrators can review tasks' using errcode = '42501';
      end if;
      if not (old.status = 'internal_review' and not url_changed and not blocker_changed
              and new.status = case action when 'review_changes' then 'changes_requested'::public.task_status
                                           when 'review_send' then 'client_review'::public.task_status
                                           else 'approved'::public.task_status end) then
        raise exception 'This status change is not allowed' using errcode = '23514';
      end if;
      if action = 'review_changes' and note is null then
        raise exception 'Describe the changes you are requesting' using errcode = '23514';
      end if;
    when 'client_approve', 'client_changes' then
      if not manager then
        raise exception 'Only administrators can record the client''s decision' using errcode = '42501';
      end if;
      if not (old.status = 'client_review' and not url_changed and not blocker_changed
              and new.status = case action when 'client_approve' then 'approved'::public.task_status
                                           else 'changes_requested'::public.task_status end) then
        raise exception 'This status change is not allowed' using errcode = '23514';
      end if;
      if note is null then
        raise exception 'Record who decided and how, or what the client asked for' using errcode = '23514';
      end if;
    when 'deliver' then
      if not (old.status = 'approved' and new.status = 'delivered' and not blocker_changed) then
        raise exception 'Only an approved task can be delivered' using errcode = '23514';
      end if;
      if new.delivery_url is null or new.delivery_url !~ '^https?://[^\s]+$' or char_length(new.delivery_url) > 2000 then
        raise exception 'A valid final link (http or https) is required' using errcode = '23514';
      end if;
    when 'correct_link' then
      if not (old.status = 'delivered' and not status_changed and not blocker_changed) then
        raise exception 'The final link can only be corrected on a delivered task' using errcode = '23514';
      end if;
      if new.delivery_url is null or new.delivery_url !~ '^https?://[^\s]+$' or char_length(new.delivery_url) > 2000 then
        raise exception 'A valid final link (http or https) is required' using errcode = '23514';
      end if;
      if not url_changed then
        raise exception 'The new final link is the same as the current one' using errcode = '23514';
      end if;
      if note is null then
        raise exception 'Give a reason for correcting the final link' using errcode = '23514';
      end if;
    when 'reopen' then
      if not manager then
        raise exception 'Only administrators can reopen tasks' using errcode = '42501';
      end if;
      if not (old.status in ('approved', 'delivered') and new.status = 'changes_requested' and not url_changed and not blocker_changed) then
        raise exception 'Only an approved or delivered task can be reopened' using errcode = '23514';
      end if;
      if note is null or source is null or source not in ('internal', 'client') then
        raise exception 'Give a reason and say whether the request is internal or from the client' using errcode = '23514';
      end if;
    when 'cancel' then
      if not manager then
        raise exception 'Only administrators can cancel tasks' using errcode = '42501';
      end if;
      if not (open_status and new.status = 'cancelled' and not url_changed and not blocker_changed) then
        raise exception 'This status change is not allowed' using errcode = '23514';
      end if;
      if note is null then
        raise exception 'Give a reason for cancelling' using errcode = '23514';
      end if;
    when 'block', 'unblock' then
      if not (open_status and not status_changed and not url_changed and blocker_changed) then
        raise exception 'Only an open task can be marked blocked or unblocked' using errcode = '23514';
      end if;
      if action = 'block' and nullif(btrim(new.blocked_reason), '') is null then
        raise exception 'Say what the task is waiting for' using errcode = '23514';
      end if;
      if action = 'unblock' and new.blocked_reason is not null then
        raise exception 'This status change is not allowed' using errcode = '23514';
      end if;
    else
      raise exception 'Unknown task action' using errcode = '22023';
  end case;

  -- Derived state.
  if new.status = 'changes_requested' and status_changed then
    new.changes_source := case
      when action = 'review_changes' then 'internal'
      when action = 'client_changes' then 'client'
      else source
    end::public.feedback_source;
  elsif new.status <> 'changes_requested' then
    new.changes_source := null;
  end if;
  if new.status = 'approved' and status_changed then
    new.approved_at := now();
  end if;
  if new.status = 'delivered' and status_changed then
    new.delivered_at := now();
  end if;
  if action = 'reopen' then
    new.approved_at := null;
    new.delivered_at := null;
  end if;
  if new.status in ('delivered', 'cancelled') then
    new.blocked_reason := null;
  else
    new.blocked_reason := nullif(btrim(new.blocked_reason), '');
  end if;

  new.title := btrim(new.title);
  new.updated_at := now();
  return new;
end;
$$;

create or replace function private.record_task_changes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  action text := private.task_input('action');
  note text := private.task_input('note');
begin
  if new.assigned_to is distinct from old.assigned_to then
    insert into public.task_events (task_id, actor_id, kind, details)
    values (new.id, actor, 'reassigned', jsonb_build_object('from', old.assigned_to, 'to', new.assigned_to));
  end if;

  if action is null or not ((new.status, new.delivery_url, new.blocked_reason) is distinct from (old.status, old.delivery_url, old.blocked_reason)) then
    return new;
  end if;

  insert into public.task_events (task_id, actor_id, kind, body, details)
  select new.id, actor, e.kind::public.task_event_kind, note, e.details
  from (values (
    case action
      when 'review_send' then 'internal_approved'
      when 'review_approve' then 'internal_approved'
      when 'review_changes' then 'changes_requested'
      when 'client_changes' then 'changes_requested'
      when 'client_approve' then 'client_approved'
      when 'deliver' then 'delivered'
      when 'correct_link' then 'delivery_link_changed'
      when 'reopen' then 'reopened'
      when 'block' then 'blocked'
      when 'unblock' then 'unblocked'
      else 'status_changed'
    end,
    case action
      when 'review_send' then jsonb_build_object('from', old.status, 'to', new.status, 'client_review_skipped', false)
      when 'review_approve' then jsonb_build_object('from', old.status, 'to', new.status, 'client_review_skipped', true)
      when 'review_changes' then jsonb_build_object('from', old.status, 'source', 'internal')
      when 'client_changes' then jsonb_build_object('from', old.status, 'source', 'client')
      when 'client_approve' then jsonb_build_object('from', old.status)
      when 'deliver' then jsonb_build_object('from', old.status, 'url', new.delivery_url, 'previous_url', old.delivery_url)
      when 'correct_link' then jsonb_build_object('from_url', old.delivery_url, 'to_url', new.delivery_url)
      when 'reopen' then jsonb_build_object('from', old.status, 'source', new.changes_source, 'previous_url', old.delivery_url)
      when 'block' then jsonb_build_object('reason', new.blocked_reason)
      when 'unblock' then jsonb_build_object('previous_reason', old.blocked_reason)
      else jsonb_build_object('from', old.status, 'to', new.status)
    end
  )) as e (kind, details);
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Task actions (SECURITY INVOKER: RLS and the guard apply). One update per action.
-- ---------------------------------------------------------------------------------------------------

create function private.perform_task_action(
  target_task uuid,
  action_name text,
  note text default null,
  new_status public.task_status default null,
  new_url text default null,
  new_blocked_reason text default null,
  clear_blocker boolean default false,
  source public.feedback_source default null
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if char_length(note) > 5000 or char_length(new_blocked_reason) > 500 or char_length(new_url) > 2000 then
    raise exception 'The text is too long' using errcode = '22001';
  end if;
  perform set_config('housemedia.task_action', action_name, true);
  perform set_config('housemedia.task_note', coalesce(note, ''), true);
  perform set_config('housemedia.task_source', coalesce(source::text, ''), true);

  -- new_url null = leave the link alone; any other value (deliver / correct_link) sets exactly that value, and an
  -- empty one becomes null, which the guard refuses — a delivery never silently reuses an earlier link.
  update public.tasks
  set status = coalesce(new_status, status),
      delivery_url = case when new_url is null then delivery_url else nullif(btrim(new_url), '') end,
      blocked_reason = case when clear_blocker then null else coalesce(new_blocked_reason, blocked_reason) end
  where id = target_task;
  if not found then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;

  perform set_config('housemedia.task_action', '', true);
  perform set_config('housemedia.task_note', '', true);
  perform set_config('housemedia.task_source', '', true);
end;
$$;

create or replace function public.start_task(task uuid)
returns void
language sql
set search_path = ''
as $$
  select private.perform_task_action(task, 'start', null, 'in_progress');
$$;

create or replace function public.submit_task(task uuid, note text default null)
returns void
language sql
set search_path = ''
as $$
  select private.perform_task_action(task, 'submit', note, 'internal_review');
$$;

drop function private.run_task_action(uuid, text, public.task_status, text);

-- decision: send_to_client | approve_without_client | request_changes
create function public.review_task(task uuid, decision text, note text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  case decision
    when 'send_to_client' then perform private.perform_task_action(task, 'review_send', note, 'client_review');
    when 'approve_without_client' then perform private.perform_task_action(task, 'review_approve', note, 'approved');
    when 'request_changes' then perform private.perform_task_action(task, 'review_changes', note, 'changes_requested');
    else raise exception 'Unknown review decision' using errcode = '22023';
  end case;
end;
$$;

-- decision: approved | changes_requested — recorded by the manager on the client's behalf (D6).
create function public.record_client_decision(task uuid, decision text, note text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  case decision
    when 'approved' then perform private.perform_task_action(task, 'client_approve', note, 'approved');
    when 'changes_requested' then perform private.perform_task_action(task, 'client_changes', note, 'changes_requested');
    else raise exception 'Unknown client decision' using errcode = '22023';
  end case;
end;
$$;

create function public.deliver_task(task uuid, url text, note text default null)
returns void
language sql
set search_path = ''
as $$
  select private.perform_task_action(task, 'deliver', note, 'delivered', coalesce(url, ''));
$$;

create function public.set_delivery_link(task uuid, url text, reason text)
returns void
language sql
set search_path = ''
as $$
  select private.perform_task_action(task, 'correct_link', reason, null, coalesce(url, ''));
$$;

create function public.reopen_task(task uuid, source public.feedback_source, reason text)
returns void
language sql
set search_path = ''
as $$
  select private.perform_task_action(task, 'reopen', reason, 'changes_requested', source => source);
$$;

create function public.cancel_task(task uuid, reason text)
returns void
language sql
set search_path = ''
as $$
  select private.perform_task_action(task, 'cancel', reason, 'cancelled');
$$;

-- reason null or empty clears the blocker.
create function public.set_task_blocked(task uuid, reason text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if nullif(btrim(reason), '') is null then
    perform private.perform_task_action(task, 'unblock', null, clear_blocker => true);
  else
    perform private.perform_task_action(task, 'block', null, new_blocked_reason => btrim(reason));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------------------------------

revoke execute on function
  private.task_input(text),
  private.perform_task_action(uuid, text, text, public.task_status, text, text, boolean, public.feedback_source),
  public.review_task(uuid, text, text),
  public.record_client_decision(uuid, text, text),
  public.deliver_task(uuid, text, text),
  public.set_delivery_link(uuid, text, text),
  public.reopen_task(uuid, public.feedback_source, text),
  public.cancel_task(uuid, text),
  public.set_task_blocked(uuid, text)
from public, anon, authenticated, service_role;

-- start_task / submit_task were replaced in place and keep their D-2 grants.
grant execute on function
  private.task_input(text),
  private.perform_task_action(uuid, text, text, public.task_status, text, text, boolean, public.feedback_source)
to authenticated;

grant execute on function
  public.review_task(uuid, text, text),
  public.record_client_decision(uuid, text, text),
  public.deliver_task(uuid, text, text),
  public.set_delivery_link(uuid, text, text),
  public.reopen_task(uuid, public.feedback_source, text),
  public.cancel_task(uuid, text),
  public.set_task_blocked(uuid, text)
to authenticated;
