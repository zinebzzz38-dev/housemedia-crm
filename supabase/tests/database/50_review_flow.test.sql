-- HouseMedia CRM — D-3 review, approval and delivery (design 08 rev. 4, §4, §9.4–§9.7).
-- Rollback-only; run with supabase/tests/run-sql-tests.mjs.

begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

\ir _helpers.sql

select tests.create_active_user('admin@hm.test', array['admin']::public.app_role[]);
select tests.create_active_user('pm@hm.test', array['project_manager']::public.app_role[]);
select tests.create_active_user('designer@hm.test');
select tests.create_active_user('editor@hm.test');

create function tests.task(title text) returns uuid language sql stable security definer set search_path = ''
  as $$ select id from public.tasks where tasks.title = task.title $$;
grant execute on function tests.task(text) to anon, authenticated, service_role;
create function tests.state(title text) returns text language sql stable as $$
  select status || '|' || coalesce(changes_source::text, '-') || '|' || (approved_at is not null) || '|' || (delivered_at is not null)
         || '|' || coalesce(delivery_url, '-') || '|' || coalesce(blocked_reason, '-')
  from public.tasks where id = tests.task(state.title)
$$;
create function tests.event_count(title text) returns integer language sql stable
  as $$ select count(*)::int from public.task_events where task_id = tests.task(title) $$;
-- Run a task RPC as a user.
create function tests.act(user_email text, call text) returns text language sql
  as $$ select tests.value_as('authenticated', user_email, 'select (' || call || ')::text') $$;

select tests.run_as('authenticated', 'admin@hm.test', $$ insert into public.clients (name) values ('Noor Villas') $$);
select tests.run_as('authenticated', 'admin@hm.test', $$ insert into public.projects (client_id, name) values ((select id from public.clients where name = 'Noor Villas'), 'Launch') $$);
select tests.run_as('authenticated', 'admin@hm.test', $$
  insert into public.tasks (project_id, title, kind, assigned_to)
  select p.id, t.title, 'design', (select id from public.profiles where email = 'designer@hm.test')
  from public.projects p, (values ('Cycle'), ('Second'), ('Cancel me'), ('Blocker')) as t (title) where p.name = 'Launch' $$);

-- ---------------------------------------------------------------------------------------------------
-- Full cycle with internal and client feedback (§9.5)
-- ---------------------------------------------------------------------------------------------------
select tests.act('designer@hm.test', $$ public.start_task(tests.task('Cycle')) $$);
select tests.act('designer@hm.test', $$ public.submit_task(tests.task('Cycle'), 'v1') $$);

select throws_ok($$ select tests.act('designer@hm.test', $q$ public.review_task(tests.task('Cycle'), 'approve_without_client') $q$) $$,
  '42501', 'Only administrators can review tasks', 'RV1 the owner cannot approve their own work');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.review_task(tests.task('Cycle'), 'request_changes') $q$) $$,
  '23514', 'Describe the changes you are requesting', 'RV2 requesting changes needs a feedback note');
select tests.act('admin@hm.test', $$ public.review_task(tests.task('Cycle'), 'request_changes', 'Logo too small') $$);
select is(tests.state('Cycle'), 'changes_requested|internal|false|false|-|-', 'RV3 internal changes requested; source internal');

select tests.act('designer@hm.test', $$ public.start_task(tests.task('Cycle')) $$);
select is(tests.state('Cycle'), 'in_progress|-|false|false|-|-', 'RV4 the owner resumes work (transition 8)');
select tests.act('designer@hm.test', $$ public.submit_task(tests.task('Cycle'), 'v2') $$);
select tests.act('admin@hm.test', $$ public.review_task(tests.task('Cycle'), 'send_to_client') $$);
select is(tests.state('Cycle'), 'client_review|-|false|false|-|-', 'RV5 sent to the client');

select throws_ok($$ select tests.act('designer@hm.test', $q$ public.record_client_decision(tests.task('Cycle'), 'approved', 'by phone') $q$) $$,
  '42501', 'Only administrators can record the client''s decision', 'RV6 the owner cannot record the client''s decision');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.record_client_decision(tests.task('Cycle'), 'changes_requested', null) $q$) $$,
  '23514', 'Record who decided and how, or what the client asked for', 'RV7 a client decision needs a note');
select tests.act('admin@hm.test', $$ public.record_client_decision(tests.task('Cycle'), 'changes_requested', 'Client wants Arabic headline') $$);
select is(tests.state('Cycle'), 'changes_requested|client|false|false|-|-', 'RV8 client changes requested; source client');

select tests.act('designer@hm.test', $$ public.start_task(tests.task('Cycle')) $$);
select tests.act('designer@hm.test', $$ public.submit_task(tests.task('Cycle'), 'v3') $$);
select tests.act('admin@hm.test', $$ public.review_task(tests.task('Cycle'), 'send_to_client') $$);
select tests.act('admin@hm.test', $$ public.record_client_decision(tests.task('Cycle'), 'approved', 'Ahmed approved by WhatsApp') $$);
select is(tests.state('Cycle'), 'approved|-|true|false|-|-', 'RV9 client approval recorded; approved_at set; not yet delivered');

-- ---------------------------------------------------------------------------------------------------
-- Delivery and the final link (§4.4, §9.6)
-- ---------------------------------------------------------------------------------------------------
select throws_ok($$ select tests.act('designer@hm.test', $q$ public.deliver_task(tests.task('Cycle'), null) $q$) $$,
  '23514', 'A valid final link (http or https) is required', 'DL1 delivery without a URL is refused');
select throws_ok($$ select tests.act('designer@hm.test', $q$ public.deliver_task(tests.task('Cycle'), 'drive.example/final') $q$) $$,
  '23514', 'A valid final link (http or https) is required', 'DL1 delivery with a non-http(s) URL is refused');
select throws_ok($$ select tests.act('editor@hm.test', $q$ public.deliver_task(tests.task('Cycle'), 'https://drive.example/final') $q$) $$,
  'P0002', 'Task not found', 'DL2 another member cannot deliver the task');
select is(tests.state('Cycle'), 'approved|-|true|false|-|-', 'DL2 refusals changed nothing');
select tests.act('designer@hm.test', $$ public.deliver_task(tests.task('Cycle'), 'https://drive.example/final-v1', 'Sent to client') $$);
select is(tests.state('Cycle'), 'delivered|-|true|true|https://drive.example/final-v1|-', 'DL3 the owner delivers their approved task (D3)');

select is(tests.value_as('authenticated', 'admin@hm.test', $$
  select string_agg(kind || coalesce(':' || (details ->> 'source'), '') || coalesce(':' || (details ->> 'client_review_skipped'), ''), ',' order by id)
  from public.task_events where task_id = tests.task('Cycle') $$),
  'status_changed,status_changed,changes_requested:internal,status_changed,status_changed,internal_approved:false,'
  || 'changes_requested:client,status_changed,status_changed,internal_approved:false,client_approved,delivered',
  'H1 one event per action, in order, with feedback sources');
select results_eq(
  $$ select actor_id, body from public.task_events where task_id = tests.task('Cycle') and kind = 'client_approved' $$,
  $$ values (tests.uid('admin@hm.test'), 'Ahmed approved by WhatsApp'::text) $$, 'H2 the client approval is attributed to the manager with the note');
select results_eq(
  $$ select details ->> 'url', details ->> 'previous_url', actor_id from public.task_events where task_id = tests.task('Cycle') and kind = 'delivered' $$,
  $$ values ('https://drive.example/final-v1'::text, null::text, tests.uid('designer@hm.test')) $$, 'H3 the delivery records the final URL');

-- Corrections
select throws_ok($$ select tests.act('designer@hm.test', $q$ public.set_delivery_link(tests.task('Cycle'), 'https://drive.example/final-v2', null) $q$) $$,
  '23514', 'Give a reason for correcting the final link', 'LK1 a correction needs a reason');
select throws_ok($$ select tests.act('designer@hm.test', $q$ public.set_delivery_link(tests.task('Cycle'), 'https://drive.example/final-v1', 'same') $q$) $$,
  '23514', 'The new final link is the same as the current one', 'LK1 the same URL is refused');
select throws_ok($$ select tests.act('designer@hm.test', $q$ public.set_delivery_link(tests.task('Cycle'), 'not a url', 'typo') $q$) $$,
  '23514', 'A valid final link (http or https) is required', 'LK1 an invalid URL is refused');
select throws_ok($$ select tests.act('editor@hm.test', $q$ public.set_delivery_link(tests.task('Cycle'), 'https://x.example/f', 'mine') $q$) $$,
  'P0002', 'Task not found', 'LK2 another member cannot correct it');
select is(tests.state('Cycle') || '|' || tests.event_count('Cycle'), 'delivered|-|true|true|https://drive.example/final-v1|-|12',
  'LK3 refused corrections left the link and the history unchanged');
select tests.act('designer@hm.test', $$ public.set_delivery_link(tests.task('Cycle'), 'https://drive.example/final-v1b', 'Wrong folder shared') $$);
select results_eq(
  $$ select details ->> 'from_url', details ->> 'to_url', body, actor_id, created_at is not null from public.task_events
     where task_id = tests.task('Cycle') and kind = 'delivery_link_changed' $$,
  $$ values ('https://drive.example/final-v1'::text, 'https://drive.example/final-v1b'::text, 'Wrong folder shared'::text, tests.uid('designer@hm.test'), true) $$,
  'LK4 a correction records previous URL, new URL, actor, time and reason');

-- Direct API bypass attempts
select throws_ok($$ select tests.run_as('authenticated', 'designer@hm.test', $q$ update public.tasks set delivery_url = 'https://evil.example' where id = tests.task('Cycle') $q$) $$,
  '42501', 'Use the task actions to change the status, blocker or final link', 'BP1 the owner cannot PATCH the final link');
select throws_ok($$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.tasks set delivery_url = 'https://evil.example' where id = tests.task('Cycle') $q$) $$,
  '42501', 'Use the task actions to change the status, blocker or final link', 'BP1 neither can a manager');
select throws_ok($$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.tasks set status = 'delivered', delivery_url = 'https://x.example/f' where id = tests.task('Second') $q$) $$,
  '42501', 'Use the task actions to change the status, blocker or final link', 'BP2 delivery cannot be PATCHed');
create function tests.direct_status_refused(user_email text, target text) returns boolean language plpgsql as $$
begin
  perform tests.run_as('authenticated', user_email, format('update public.tasks set status = %L where id = tests.task(%L)', target, 'Second'));
  return false;
exception when insufficient_privilege then
  perform tests.reset_session();
  return true;
end;
$$;
select is(
  (select string_agg(s, ',') from unnest(array['in_progress','internal_review','changes_requested','client_review','approved','delivered','cancelled']) s
   where not tests.direct_status_refused('admin@hm.test', s)), null, 'BP3 a manager''s direct PATCH to every status is refused');
select is(
  (select string_agg(s, ',') from unnest(array['in_progress','internal_review','changes_requested','client_review','approved','delivered','cancelled']) s
   where not tests.direct_status_refused('designer@hm.test', s)), null, 'BP3 the owner''s direct PATCH to every status is refused');
select is(tests.state('Second') || '|' || tests.event_count('Second'), 'todo|-|false|false|-|-|0', 'BP4 nothing changed and no event was written');

-- ---------------------------------------------------------------------------------------------------
-- Reopening (Q4) and re-delivery
-- ---------------------------------------------------------------------------------------------------
select throws_ok($$ select tests.act('designer@hm.test', $q$ public.reopen_task(tests.task('Cycle'), 'client', 'More changes') $q$) $$,
  '42501', 'Only administrators can reopen tasks', 'RO1 the owner cannot reopen');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.reopen_task(tests.task('Cycle'), 'client', null) $q$) $$,
  '23514', 'Give a reason and say whether the request is internal or from the client', 'RO2 reopening needs a reason');
select tests.act('admin@hm.test', $$ public.reopen_task(tests.task('Cycle'), 'client', 'Client found a typo after publishing') $$);
select is(tests.state('Cycle'), 'changes_requested|client|false|false|https://drive.example/final-v1b|-', 'RO3 reopened: client changes, stamps cleared, previous link kept');
select is(tests.event_count('Cycle'), 14, 'RO3 one reopened event; earlier history untouched');
select is((select count(*)::int from public.task_events where task_id = tests.task('Cycle') and kind in ('client_approved', 'delivered')), 2,
  'RO4 the earlier approval and delivery events are preserved');
select tests.act('designer@hm.test', $$ public.start_task(tests.task('Cycle')) $$);
select tests.act('designer@hm.test', $$ public.submit_task(tests.task('Cycle')) $$);
select tests.act('admin@hm.test', $$ public.review_task(tests.task('Cycle'), 'approve_without_client') $$);
select throws_ok($$ select tests.act('designer@hm.test', $q$ public.deliver_task(tests.task('Cycle'), '') $q$) $$,
  '23514', 'A valid final link (http or https) is required', 'RO5 re-delivery needs a link again (the previous one is not reused)');
select tests.act('admin@hm.test', $$ public.deliver_task(tests.task('Cycle'), 'https://drive.example/final-v2') $$);
select results_eq(
  $$ select details ->> 'url', details ->> 'previous_url' from public.task_events where task_id = tests.task('Cycle') and kind = 'delivered' order by id desc limit 1 $$,
  $$ values ('https://drive.example/final-v2'::text, 'https://drive.example/final-v1b'::text) $$, 'RO6 the new delivery records the previous link');
select is(
  (select string_agg(coalesce(details ->> 'url', details ->> 'to_url'), ' → ' order by id) from public.task_events
   where task_id = tests.task('Cycle') and kind in ('delivered', 'delivery_link_changed')),
  'https://drive.example/final-v1 → https://drive.example/final-v1b → https://drive.example/final-v2', 'RO7 every final link is in the history');

select tests.act('designer@hm.test', $$ public.start_task(tests.task('Second')) $$);
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.reopen_task(tests.task('Second'), 'internal', 'x') $q$) $$,
  '23514', 'Only an approved or delivered task can be reopened', 'RO8 a task in progress cannot be reopened');
select tests.act('designer@hm.test', $$ public.submit_task(tests.task('Second')) $$);
select tests.act('admin@hm.test', $$ public.review_task(tests.task('Second'), 'approve_without_client') $$);
select tests.act('admin@hm.test', $$ public.reopen_task(tests.task('Second'), 'internal', 'Wrong size') $$);
select is(tests.state('Second'), 'changes_requested|internal|false|false|-|-', 'RO9 an approved task can be reopened (internal)');

-- ---------------------------------------------------------------------------------------------------
-- Transition table refusals (§9.4)
-- ---------------------------------------------------------------------------------------------------
select throws_ok($$ select tests.act('designer@hm.test', $q$ public.submit_task(tests.task('Cancel me')) $q$) $$,
  '23514', 'This status change is not allowed', 'TT1 todo → internal_review is refused');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.review_task(tests.task('Cancel me'), 'send_to_client') $q$) $$,
  '23514', 'This status change is not allowed', 'TT2 review outside internal review is refused');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.deliver_task(tests.task('Cancel me'), 'https://x.example/f') $q$) $$,
  '23514', 'Only an approved task can be delivered', 'TT3 todo → delivered is refused');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.record_client_decision(tests.task('Cancel me'), 'approved', 'x') $q$) $$,
  '23514', 'This status change is not allowed', 'TT4 a client decision outside client review is refused');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.review_task(tests.task('Cancel me'), 'something') $q$) $$,
  '22023', 'Unknown review decision', 'TT5 unknown decisions are refused');
select throws_ok($$ select tests.act('pm@hm.test', $q$ public.review_task(tests.task('Second'), 'send_to_client') $q$) $$,
  'P0002', 'Task not found', 'TT6 a project manager without the task cannot review (D1)');

-- ---------------------------------------------------------------------------------------------------
-- Cancelling
-- ---------------------------------------------------------------------------------------------------
select throws_ok($$ select tests.act('designer@hm.test', $q$ public.cancel_task(tests.task('Cancel me'), 'not needed') $q$) $$,
  '42501', 'Only administrators can cancel tasks', 'CA1 the owner cannot cancel');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.cancel_task(tests.task('Cancel me'), null) $q$) $$,
  '23514', 'Give a reason for cancelling', 'CA2 cancelling needs a reason');
select tests.act('admin@hm.test', $$ public.cancel_task(tests.task('Cancel me'), 'Client dropped the poster') $$);
select is(tests.state('Cancel me'), 'cancelled|-|false|false|-|-', 'CA3 cancelled');
select results_eq(
  $$ select kind::text, body from public.task_events where task_id = tests.task('Cancel me') $$,
  $$ values ('status_changed'::text, 'Client dropped the poster'::text) $$, 'CA3 recorded with the reason');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.start_task(tests.task('Cancel me')) $q$) $$,
  '23514', 'This status change is not allowed', 'CA4 nothing leaves cancelled');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.reopen_task(tests.task('Cancel me'), 'internal', 'x') $q$) $$,
  '23514', 'Only an approved or delivered task can be reopened', 'CA4 a cancelled task cannot be reopened');

-- ---------------------------------------------------------------------------------------------------
-- Blocker (Q1)
-- ---------------------------------------------------------------------------------------------------
select tests.act('designer@hm.test', $$ public.set_task_blocked(tests.task('Blocker'), ' Waiting for property photos ') $$);
select is(tests.state('Blocker'), 'todo|-|false|false|-|Waiting for property photos', 'BL1 the owner marks the task blocked; status unchanged');
select tests.act('designer@hm.test', $$ public.start_task(tests.task('Blocker')) $$);
select is(tests.state('Blocker'), 'in_progress|-|false|false|-|Waiting for property photos', 'BL2 the blocker survives status changes');
select tests.act('designer@hm.test', $$ public.set_task_blocked(tests.task('Blocker'), null) $$);
select is(tests.state('Blocker'), 'in_progress|-|false|false|-|-', 'BL3 and is cleared');
select is(tests.value_as('authenticated', 'admin@hm.test', $$ select string_agg(kind::text, ',' order by id) from public.task_events where task_id = tests.task('Blocker') $$),
  'blocked,status_changed,unblocked', 'BL4 blocked and unblocked are on the history');
select throws_ok($$ select tests.act('editor@hm.test', $q$ public.set_task_blocked(tests.task('Blocker'), 'x') $q$) $$,
  'P0002', 'Task not found', 'BL5 another member cannot block the task');
select throws_ok($$ select tests.act('admin@hm.test', $q$ public.set_task_blocked(tests.task('Cancel me'), 'x') $q$) $$,
  '23514', 'Only an open task can be marked blocked or unblocked', 'BL6 a cancelled task cannot be blocked');
select throws_ok($$ select tests.run_as('authenticated', 'designer@hm.test', $q$ update public.tasks set blocked_reason = 'x' where id = tests.task('Blocker') $q$) $$,
  '42501', 'Use the task actions to change the status, blocker or final link', 'BL7 the blocker cannot be PATCHed');

-- ---------------------------------------------------------------------------------------------------
-- Completion once work is closed (§6)
-- ---------------------------------------------------------------------------------------------------
select throws_ok($$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.projects set status = 'completed' where name = 'Launch' $q$) $$,
  '23514', null, 'AR1 open tasks still block completion');
select tests.act('admin@hm.test', $$ public.cancel_task(tests.task('Second'), 'Merged into Cycle') $$);
select tests.act('admin@hm.test', $$ public.cancel_task(tests.task('Blocker'), 'No photos') $$);
select is(tests.run_as('authenticated', 'admin@hm.test', $$ update public.projects set status = 'completed' where name = 'Launch' $$),
  1::bigint, 'AR2 once every task is delivered or cancelled, the project can be completed');

select * from finish();
rollback;
