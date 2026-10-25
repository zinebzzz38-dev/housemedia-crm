-- HouseMedia CRM — EMERGENCY ROLLBACK of the delivery migrations (D-1 … D-3):
--   20261025120000_delivery_clients.sql
--   20261025130000_delivery_projects_tasks.sql
--   20261025140000_delivery_review_flow.sql
--
-- READ docs/release/BACKUP_AND_RECOVERY.md FIRST. This script:
--   * PERMANENTLY DELETES every client, private contact row, project, task, link and task history entry;
--   * removes the delivery functions and types, and the three rows in the migration history;
--   * leaves leads, follow-ups, users, roles and invitations untouched (they are not modified by D-1 … D-3);
--   * cannot remove the enum value lead_activity_kind 'converted_to_client' (PostgreSQL has no DROP VALUE), so
--     "created a client" entries stay in lead timelines.
-- Prefer restoring the backup taken just before the migration when nothing was entered since. Use this script only
-- when the delivery data may be discarded, and take a fresh backup first.
--
-- It refuses to run unless the operator confirms in the same session:
--   set housemedia.confirm_delivery_rollback = 'yes';
--   \i docs/release/delivery-rollback.sql
-- Rehearsed on a throwaway database by supabase/tests/scratch/upgrade.e2e.mjs (npm run test:db:upgrade).

begin;

do $$
begin
  if current_setting('housemedia.confirm_delivery_rollback', true) is distinct from 'yes' then
    raise exception 'Refusing to run: set housemedia.confirm_delivery_rollback = ''yes'' first (this deletes all delivery data).';
  end if;
end;
$$;

drop table if exists public.task_events, public.task_links, public.tasks, public.projects, public.client_private, public.clients cascade;

do $$
declare
  fn regprocedure;
begin
  for fn in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname in ('cancel_task', 'convert_lead_to_client', 'deliver_task', 'record_client_decision',
             'reopen_task', 'review_task', 'set_delivery_link', 'set_task_blocked', 'start_task', 'submit_task'))
       or (n.nspname = 'private' and p.proname in ('can_access_client', 'can_access_project', 'can_access_task', 'guard_client_insert',
             'guard_client_private_update', 'guard_client_update', 'guard_project_write', 'guard_task_comment', 'guard_task_insert',
             'guard_task_link', 'guard_task_update', 'is_delivery_manager', 'is_task_owner', 'lead_conversion_source',
             'perform_task_action', 'record_client_created', 'record_task_changes', 'record_task_link_changes', 'run_task_action',
             'task_input'))
  loop
    execute format('drop function %s', fn);
  end loop;
end;
$$;

drop type if exists public.task_event_kind, public.task_link_kind, public.feedback_source, public.task_status,
  public.task_kind, public.project_status, public.client_status;

do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version in ('20261025120000', '20261025130000', '20261025140000');
  end if;
end;
$$;

commit;
