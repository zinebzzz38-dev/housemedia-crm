-- HouseMedia CRM — D-2 projects and tasks (design 08 rev. 4, §3.3–§3.6, §4.3, §5.1, §6, §9.2–§9.4, §9.7).
-- Rollback-only; run with supabase/tests/run-sql-tests.mjs.

begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

\ir _helpers.sql

select tests.create_active_user('admin@hm.test', array['admin']::public.app_role[]);
select tests.create_active_user('strategist@hm.test', array['strategist']::public.app_role[]);
select tests.create_active_user('pm@hm.test', array['project_manager']::public.app_role[]);
select tests.create_active_user('designer@hm.test');
select tests.create_active_user('editor@hm.test');
select tests.create_user('pending@hm.test');

create function tests.client(name text) returns uuid language sql stable security definer set search_path = ''
  as $$ select id from public.clients where clients.name = client.name $$;
create function tests.project(name text) returns uuid language sql stable security definer set search_path = ''
  as $$ select id from public.projects where projects.name = project.name $$;
create function tests.task(title text) returns uuid language sql stable security definer set search_path = ''
  as $$ select id from public.tasks where tasks.title = task.title $$;
grant execute on function tests.client(text), tests.project(text), tests.task(text) to anon, authenticated, service_role;
create function tests.events(title text) returns text language sql stable as $$
  select coalesce(string_agg(kind::text, ',' order by id), '') from public.task_events where task_id = tests.task(title)
$$;

select tests.run_as('authenticated', 'admin@hm.test', $$ insert into public.clients (name, city) values ('Noor Villas', 'Riyadh') $$);
update public.client_private set email = 'private@noor.test', phone = '+966500000001' where client_id = tests.client('Noor Villas');
select tests.run_as('authenticated', 'admin@hm.test', $$ insert into public.clients (name) values ('Other Client') $$);

-- ---------------------------------------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'admin@hm.test',
    $$ insert into public.projects (client_id, name, brief, due_date) values (tests.client('Noor Villas'), ' Launch ', 'Villa launch campaign', '2030-03-01') $$),
  1::bigint, 'PR1 a manager creates a project');
select results_eq(
  $$ select name, status::text, created_by from public.projects where client_id = tests.client('Noor Villas') $$,
  $$ values ('Launch'::text, 'active'::text, tests.uid('admin@hm.test')) $$, 'PR1 name trimmed, active, created_by stamped');
select tests.run_as('authenticated', 'admin@hm.test', $$ insert into public.projects (client_id, name) values (tests.client('Other Client'), 'Other Project') $$);
select throws_ok(
  $$ select tests.run_as('authenticated', 'designer@hm.test', $q$ insert into public.projects (client_id, name) values (tests.client('Noor Villas'), 'X') $q$) $$,
  '42501', null, 'PR2 a member cannot create projects');
select throws_ok(
  $$ select tests.run_as('authenticated', 'strategist@hm.test', $q$ insert into public.projects (client_id, name) values (tests.client('Noor Villas'), 'X') $q$) $$,
  '42501', null, 'PR2 a strategist cannot create projects');
select throws_ok(
  $$ select tests.run_as('authenticated', 'pm@hm.test', $q$ insert into public.projects (client_id, name) values (tests.client('Noor Villas'), 'X') $q$) $$,
  '42501', null, 'PR2 a project manager cannot create projects (D1)');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.projects set client_id = tests.client('Other Client') where name = 'Launch' $q$) $$,
  '42501', null, 'PR3 a project cannot move to another client');

-- ---------------------------------------------------------------------------------------------------
-- Tasks: creation and visibility
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'admin@hm.test',
    $$ insert into public.tasks (project_id, title, kind, assigned_to, due_date, brief) values (tests.project('Launch'), 'Reel 1', 'video', tests.uid('editor@hm.test'), '2030-02-20', 'Walkthrough reel, 30 s') $$),
  1::bigint, 'TK1 a manager creates a task for the video editor');
select tests.run_as('authenticated', 'admin@hm.test',
  $$ insert into public.tasks (project_id, title, kind, assigned_to) values (tests.project('Launch'), 'Poster', 'design', tests.uid('designer@hm.test')) $$);
select tests.run_as('authenticated', 'admin@hm.test',
  $$ insert into public.tasks (project_id, title, kind, assigned_to) values (tests.project('Other Project'), 'Other task', 'copy', tests.uid('designer@hm.test')) $$);
select results_eq(
  $$ select status::text, created_by, delivery_url, approved_at from public.tasks where title = 'Reel 1' $$,
  $$ values ('todo'::text, tests.uid('admin@hm.test'), null::text, null::timestamptz) $$, 'TK1 starts as todo; created_by stamped');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.tasks (project_id, title, kind, assigned_to) values (tests.project('Launch'), 'X', 'other', tests.uid('pending@hm.test')) $q$) $$,
  '23514', 'Tasks can only be assigned to active team members', 'TK2 tasks cannot be assigned to a pending account');
select throws_ok(
  $$ select tests.run_as('authenticated', 'designer@hm.test', $q$ insert into public.tasks (project_id, title, kind, assigned_to) values (tests.project('Launch'), 'X', 'other', tests.uid('designer@hm.test')) $q$) $$,
  '42501', null, 'TK2 a member cannot create tasks');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.tasks (project_id, title, kind, assigned_to, status) values (tests.project('Launch'), 'X', 'other', tests.uid('designer@hm.test'), 'approved') $q$) $$,
  '42501', null, 'TK2 the status cannot be chosen at creation');

select is(tests.value_as('authenticated', 'editor@hm.test', $$ select string_agg(title, ',' order by title) from public.tasks $$), 'Reel 1', 'TK3 the editor sees only their task');
select is(tests.value_as('authenticated', 'editor@hm.test', $$ select string_agg(name, ',') from public.projects $$), 'Launch', 'TK3 and its project');
select is(tests.value_as('authenticated', 'editor@hm.test', $$ select string_agg(name, ',') from public.clients $$), 'Noor Villas', 'TK3 and its client');
select is(tests.value_as('authenticated', 'editor@hm.test', $$ select brief from public.projects $$), 'Villa launch campaign', 'TK3 including the project brief');
select is(tests.value_as('authenticated', 'editor@hm.test', 'select count(*) from public.client_private'), '0', 'TK3 but no private client data');
select is(tests.value_as('authenticated', 'designer@hm.test', $$ select string_agg(name, ',' order by name) from public.clients $$), 'Noor Villas,Other Client', 'TK4 the designer sees the clients of both their tasks');
select is(tests.value_as('authenticated', 'strategist@hm.test', 'select count(*) from public.tasks'), '0', 'TK5 a strategist without tasks sees no tasks');
select is(tests.value_as('authenticated', 'pm@hm.test', 'select count(*) from public.projects'), '0', 'TK5 a project manager without tasks sees no projects');
select is(tests.value_as('authenticated', 'pending@hm.test', 'select count(*) from public.tasks'), '0', 'TK5 a pending account sees nothing');
select is(tests.value_as('authenticated', 'admin@hm.test', 'select count(*) from public.tasks'), '3', 'TK5 a manager sees every task');

-- ---------------------------------------------------------------------------------------------------
-- Direct updates and task actions
-- ---------------------------------------------------------------------------------------------------
select throws_ok(
  $$ select tests.run_as('authenticated', 'editor@hm.test', $q$ update public.tasks set due_date = '2031-01-01' where title = 'Reel 1' $q$) $$,
  '42501', 'Only administrators can edit or reassign tasks', 'TA1 the owner cannot change the due date');
select throws_ok(
  $$ select tests.run_as('authenticated', 'editor@hm.test', $q$ update public.tasks set brief = 'x' where title = 'Reel 1' $q$) $$,
  '42501', 'Only administrators can edit or reassign tasks', 'TA1 the owner cannot change the brief');
select throws_ok(
  $$ select tests.run_as('authenticated', 'editor@hm.test', $q$ update public.tasks set status = 'in_progress' where title = 'Reel 1' $q$) $$,
  '42501', 'Use the task actions to change the status, blocker or final link', 'TA2 the owner cannot PATCH the status directly');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.tasks set status = 'delivered', delivery_url = 'https://x.test/f' where title = 'Reel 1' $q$) $$,
  '42501', 'Use the task actions to change the status, blocker or final link', 'TA2 neither can a manager');
select throws_ok(
  $$ update public.tasks set status = 'in_progress' where title = 'Reel 1' $$,
  '42501', 'Use the task actions to change the status, blocker or final link', 'TA2 nor a trusted session');
select throws_ok(
  $$ select tests.run_as('authenticated', 'editor@hm.test', $q$ update public.tasks set approved_at = now() where title = 'Reel 1' $q$) $$,
  '42501', null, 'TA3 derived columns are not writable');
select is(tests.events('Reel 1'), '', 'TA3 refused changes left no history');

select throws_ok(
  $$ select tests.value_as('authenticated', 'editor@hm.test', $q$ select public.submit_task(tests.task('Reel 1'))::text $q$) $$,
  '23514', 'This status change is not allowed', 'TA4 submit before start is refused');
select lives_ok(
  $$ select tests.value_as('authenticated', 'editor@hm.test', $q$ select public.start_task(tests.task('Reel 1'))::text $q$) $$,
  'TA5 the owner starts the task');
select lives_ok(
  $$ select tests.value_as('authenticated', 'editor@hm.test', $q$ select public.submit_task(tests.task('Reel 1'), 'First cut ready')::text $q$) $$,
  'TA5 and submits it for review');
select results_eq(
  $$ select kind::text, actor_id, details ->> 'from', details ->> 'to', body from public.task_events where task_id = tests.task('Reel 1') order by id $$,
  $$ values ('status_changed'::text, tests.uid('editor@hm.test'), 'todo'::text, 'in_progress'::text, null::text),
            ('status_changed', tests.uid('editor@hm.test'), 'in_progress', 'internal_review', 'First cut ready') $$,
  'TA5 one event per action, with actor, from/to and note');
select throws_ok(
  $$ select tests.value_as('authenticated', 'editor@hm.test', $q$ select public.start_task(tests.task('Reel 1'))::text $q$) $$,
  '23514', 'This status change is not allowed', 'TA6 start is refused once in review');
select throws_ok(
  $$ select tests.value_as('authenticated', 'designer@hm.test', $q$ select public.start_task(tests.task('Reel 1'))::text $q$) $$,
  'P0002', 'Task not found', 'TA7 another member cannot act on the task');
select throws_ok(
  $$ select tests.value_as('authenticated', 'strategist@hm.test', $q$ select public.start_task(tests.task('Poster'))::text $q$) $$,
  'P0002', 'Task not found', 'TA7 nor a strategist');
select lives_ok(
  $$ select tests.value_as('authenticated', 'admin@hm.test', $q$ select public.start_task(tests.task('Poster'))::text $q$) $$,
  'TA8 a manager can run an owner action');
select throws_ok(
  $$ select tests.value_as('anon', null, $q$ select public.start_task(tests.task('Poster'))::text $q$) $$,
  '42501', null, 'TA9 anon cannot run task actions');

-- ---------------------------------------------------------------------------------------------------
-- Reassignment
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'admin@hm.test', $$ update public.tasks set assigned_to = tests.uid('designer@hm.test'), due_date = '2030-02-25' where title = 'Reel 1' $$),
  1::bigint, 'RA1 a manager reassigns and changes the due date');
select results_eq(
  $$ select kind::text, details ->> 'from', details ->> 'to' from public.task_events where task_id = tests.task('Reel 1') and kind = 'reassigned' $$,
  $$ values ('reassigned'::text, tests.uid('editor@hm.test')::text, tests.uid('designer@hm.test')::text) $$, 'RA1 recorded as reassigned');
select is(tests.value_as('authenticated', 'editor@hm.test', 'select count(*) from public.tasks'), '0', 'RA2 the previous owner loses access to the task');
select is(tests.value_as('authenticated', 'editor@hm.test', 'select count(*) from public.clients'), '0', 'RA2 and to its client');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.tasks set assigned_to = tests.uid('pending@hm.test') where title = 'Reel 1' $q$) $$,
  '23514', 'Tasks can only be assigned to active team members', 'RA3 reassignment to an inactive account is refused');

-- ---------------------------------------------------------------------------------------------------
-- Links
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'designer@hm.test',
    $$ insert into public.task_links (task_id, kind, label, url) values (tests.task('Poster'), 'reference', ' Brand guide ', 'https://drive.example/brand') $$),
  1::bigint, 'LK1 the owner adds a reference link');
select results_eq(
  $$ select label, added_by from public.task_links where url = 'https://drive.example/brand' $$,
  $$ values ('Brand guide'::text, tests.uid('designer@hm.test')) $$, 'LK1 label trimmed, added_by stamped');
select throws_ok(
  $$ select tests.run_as('authenticated', 'designer@hm.test', $q$ insert into public.task_links (task_id, kind, url) values (tests.task('Poster'), 'draft', 'ftp://x') $q$) $$,
  '23514', null, 'LK2 only http(s) links are accepted');
select throws_ok(
  $$ select tests.run_as('authenticated', 'editor@hm.test', $q$ insert into public.task_links (task_id, kind, url) values (tests.task('Poster'), 'draft', 'https://x.test') $q$) $$,
  '42501', null, 'LK3 another member cannot add links');
select is(
  tests.run_as('authenticated', 'designer@hm.test', $$ update public.task_links set removed_at = now() where url = 'https://drive.example/brand' $$),
  1::bigint, 'LK4 the owner removes the link (soft)');
select throws_ok(
  $$ select tests.run_as('authenticated', 'designer@hm.test', $q$ update public.task_links set removed_at = null where url = 'https://drive.example/brand' $q$) $$,
  '42501', 'This link was already removed', 'LK4 a removed link cannot be restored');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ delete from public.task_links $q$) $$,
  '42501', null, 'LK5 links cannot be deleted');
select is(tests.events('Poster'), 'status_changed,links_changed,links_changed', 'LK6 adding and removing are on the history');

-- ---------------------------------------------------------------------------------------------------
-- Comments and history integrity
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'designer@hm.test', $$ insert into public.task_events (task_id, kind, body) values (tests.task('Poster'), 'comment', ' Which logo version? ') $$),
  1::bigint, 'CM1 the owner comments');
select results_eq(
  $$ select actor_id, body from public.task_events where kind = 'comment' $$,
  $$ values (tests.uid('designer@hm.test'), 'Which logo version?'::text) $$, 'CM1 attributed to the caller');
select throws_ok(
  $$ select tests.run_as('authenticated', 'designer@hm.test', $q$ insert into public.task_events (task_id, kind, body) values (tests.task('Poster'), 'client_approved', 'fake') $q$) $$,
  '42501', null, 'CM2 users cannot write system events');
select throws_ok(
  $$ select tests.run_as('authenticated', 'editor@hm.test', $q$ insert into public.task_events (task_id, kind, body) values (tests.task('Poster'), 'comment', 'x') $q$) $$,
  '42501', null, 'CM3 no comments on tasks without access');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.task_events set body = 'edited' $q$) $$,
  '42501', null, 'CM4 history cannot be edited');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ delete from public.task_events $q$) $$,
  '42501', null, 'CM4 history cannot be deleted');
select throws_ok($$ truncate public.task_events $$, '42501', null, 'CM4 history cannot be truncated');

-- ---------------------------------------------------------------------------------------------------
-- Completion and archiving (§6)
-- ---------------------------------------------------------------------------------------------------
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.projects set status = 'completed' where name = 'Launch' $q$) $$,
  '23514', 'This project still has 2 open task(s); deliver or cancel them first', 'AR1 a project with open tasks cannot be completed');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.clients set archived_at = now() where name = 'Noor Villas' $q$) $$,
  '23514', 'This client still has 1 open project(s) and 2 open task(s); close them before archiving', 'AR2 a client with open work cannot be archived');
select tests.run_as('authenticated', 'admin@hm.test', $$ insert into public.clients (name) values ('Quiet Client') $$);
select tests.run_as('authenticated', 'admin@hm.test', $$ insert into public.projects (client_id, name) values (tests.client('Quiet Client'), 'Empty Project') $$);
select is(
  tests.run_as('authenticated', 'admin@hm.test', $$ update public.projects set status = 'completed' where name = 'Empty Project' $$),
  1::bigint, 'AR3 a project without open tasks can be completed');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.tasks (project_id, title, kind, assigned_to) values (tests.project('Empty Project'), 'Late', 'other', tests.uid('designer@hm.test')) $q$) $$,
  '23514', 'Tasks cannot be added to a closed project or an archived client', 'AR4 no new tasks in a completed project');
select is(
  tests.run_as('authenticated', 'admin@hm.test', $$ update public.clients set archived_at = now() where name = 'Quiet Client' $$),
  1::bigint, 'AR5 a client without open work can be archived');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.projects (client_id, name) values (tests.client('Quiet Client'), 'New') $q$) $$,
  '23514', 'The client is archived; restore it before adding projects', 'AR6 no new projects for an archived client');
select is(tests.value_as('authenticated', 'admin@hm.test', $$ select count(*) from public.projects where name = 'Empty Project' $$), '1', 'AR7 archived work stays readable');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ delete from public.projects $q$) $$,
  '42501', null, 'AR8 projects cannot be deleted');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ delete from public.tasks $q$) $$,
  '42501', null, 'AR8 tasks cannot be deleted');

select * from finish();
rollback;
