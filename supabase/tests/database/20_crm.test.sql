-- HouseMedia CRM — behavioural tests for invitation roles, leads, collaborators, pipeline, follow-ups and
-- the activity timeline (migrations 11–12). Rollback-only; run with supabase/tests/run-sql-tests.mjs.

begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

\ir _helpers.sql

-- Team: one of each role, plus a second and third member and a pending account.
select tests.create_active_user('admin@hm.test', array['admin']::public.app_role[]);
select tests.create_active_user('strategist@hm.test', array['strategist']::public.app_role[]);
select tests.create_active_user('pm@hm.test', array['project_manager']::public.app_role[]);
select tests.create_active_user('m1@hm.test');
select tests.create_active_user('m2@hm.test');
select tests.create_active_user('m3@hm.test');
select tests.create_user('pending@hm.test');

-- ---------------------------------------------------------------------------------------------------
-- I. Invitation roles (migration 11)
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'admin@hm.test',
    $$ insert into public.account_invitations (email, invited_role) values ('newstrat@hm.test', 'strategist') $$),
  1::bigint, 'I1 an admin invites with a chosen role');

select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ insert into public.account_invitations (email, invited_role) values ('x@hm.test', 'admin') $q$) $$,
  '42501', 'Only active administrators can invite team members', 'I2 a member cannot invite, with or without a role');

select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.account_invitations set invited_role = 'admin' $q$) $$,
  '42501', 'permission denied for table account_invitations', 'I3 the role of an invitation cannot be changed');

select tests.create_user('newstrat@hm.test', confirmed => false);
update auth.users set email_confirmed_at = now() where email = 'newstrat@hm.test';
select results_eq(
  $$ select r.role::text, r.granted_by from public.user_roles r where r.user_id = tests.uid('newstrat@hm.test') order by r.role $$,
  $$ values ('strategist'::text, tests.uid('admin@hm.test')), ('member', tests.uid('admin@hm.test')) $$,
  'I4 accepting grants the invited role (granted by the inviter) on top of member');
select is((select status::text from public.profiles where email = 'newstrat@hm.test'), 'active', 'I4 and activates the account');

-- ---------------------------------------------------------------------------------------------------
-- L. Leads: creation, provenance, visibility, ownership
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'm1@hm.test',
    $$ insert into public.leads (company_name, city, country_code, source, services) values ('  Alpha Realty ', 'Riyadh', 'SA', 'instagram', '{social_media_management,paid_advertising}') $$),
  1::bigint, 'L1 a member creates a lead');

select results_eq(
  $$ select company_name, owner_id, created_by, sourced_by, stage::text from public.leads where company_name = 'Alpha Realty' $$,
  $$ values ('Alpha Realty'::text, tests.uid('m1@hm.test'), tests.uid('m1@hm.test'), tests.uid('m1@hm.test'), 'new'::text) $$,
  'L1 owner, creator and source default to the caller; name is trimmed');

select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ insert into public.leads (company_name, owner_id) values ('X', tests.uid('m2@hm.test')) $q$) $$,
  '42501', 'Only admins and strategists can assign a lead to someone else', 'L2 a member cannot create a lead owned by someone else');

select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ insert into public.leads (company_name, sourced_by) values ('X', tests.uid('m2@hm.test')) $q$) $$,
  '42501', 'Only admins and strategists can credit a lead to someone else', 'L3 a member cannot credit a lead to someone else');

select throws_ok(
  $$ select tests.run_as('authenticated', 'pending@hm.test', $q$ insert into public.leads (company_name) values ('X') $q$) $$,
  '23514', 'The lead owner must be an active team member', 'L3 a pending account cannot create leads');

select is(
  tests.run_as('authenticated', 'strategist@hm.test',
    $$ insert into public.leads (company_name, contact_name, email, phone, city, country_code, owner_id, sourced_by) values ('Beta Homes', 'Sara', 'Sara@Beta.SA ', '+966500000000', 'Jeddah', 'SA', tests.uid('m2@hm.test'), tests.uid('m3@hm.test')) $$),
  1::bigint, 'L4 a strategist creates a lead for another owner, credited to a third person');

select results_eq(
  $$ select owner_id, created_by, sourced_by, email from public.leads where company_name = 'Beta Homes' $$,
  $$ values (tests.uid('m2@hm.test'), tests.uid('strategist@hm.test'), tests.uid('m3@hm.test'), 'sara@beta.sa'::text) $$,
  'L4 owner, creator and source are kept separately; email is normalised');

select throws_ok(
  $$ select tests.run_as('authenticated', 'strategist@hm.test', $q$ insert into public.leads (company_name, owner_id) values ('X', tests.uid('pending@hm.test')) $q$) $$,
  '23514', 'The lead owner must be an active team member', 'L4 the owner must be an active account');

select is(tests.value_as('authenticated', 'm1@hm.test', $$ select string_agg(company_name, ',' order by company_name) from public.leads $$), 'Alpha Realty', 'L5 a member sees only leads they own');
select is(tests.value_as('authenticated', 'm2@hm.test', $$ select string_agg(company_name, ',' order by company_name) from public.leads $$), 'Beta Homes', 'L5 the owner sees the lead assigned to them');
select is(tests.value_as('authenticated', 'm3@hm.test', 'select count(*) from public.leads'), '0', 'L5 sourcing a lead does not grant access to it');
select is(tests.value_as('authenticated', 'pm@hm.test', 'select count(*) from public.leads'), '0', 'L5 a project manager sees no lead they are not on');
select is(tests.value_as('authenticated', 'pending@hm.test', 'select count(*) from public.leads'), '0', 'L5 a pending account sees nothing');
select is(tests.value_as('authenticated', 'strategist@hm.test', 'select count(*) from public.leads'), '2', 'L5 a strategist sees every lead');
select is(tests.value_as('authenticated', 'admin@hm.test', 'select count(*) from public.leads'), '2', 'L5 an admin sees every lead');
select throws_ok($$ select tests.value_as('anon', null, 'select count(*) from public.leads') $$, '42501', null, 'L5 anon cannot read leads');
select is(tests.value_as('service_role', null, 'select count(*) from public.leads'), '2', 'L5 service_role can read (server-side only)');
select throws_ok($$ select tests.run_as('service_role', null, $q$ insert into public.leads (company_name) values ('X') $q$) $$, '42501', null, 'L5 service_role cannot write leads');

select is(
  tests.run_as('authenticated', 'm3@hm.test', $$ update public.leads set notes = 'hijack' where company_name = 'Beta Homes' $$),
  0::bigint, 'L6 a user without access cannot update a lead');
select is(
  tests.run_as('authenticated', 'm2@hm.test', $$ update public.leads set contact_name = 'Sara A.' where company_name = 'Beta Homes' $$),
  1::bigint, 'L7 the owner can edit the lead');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm2@hm.test', $q$ update public.leads set owner_id = tests.uid('m1@hm.test') where company_name = 'Beta Homes' $q$) $$,
  '42501', 'Only admins and strategists can change the lead owner', 'L8 the owner cannot hand the lead to someone else');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm2@hm.test', $q$ update public.leads set sourced_by = tests.uid('m2@hm.test') where company_name = 'Beta Homes' $q$) $$,
  '42501', 'permission denied for table leads', 'L9 sourced_by cannot be changed');
select throws_ok(
  $$ select tests.run_as('authenticated', 'strategist@hm.test', $q$ update public.leads set created_by = tests.uid('m2@hm.test') where company_name = 'Beta Homes' $q$) $$,
  '42501', 'permission denied for table leads', 'L9 created_by cannot be changed, even by a manager');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm2@hm.test', $q$ update public.leads set next_follow_up_at = now() where company_name = 'Beta Homes' $q$) $$,
  '42501', 'permission denied for table leads', 'L9 derived fields cannot be written');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ delete from public.leads $q$) $$,
  '42501', 'permission denied for table leads', 'L10 leads cannot be deleted, even by an admin');

select is(
  tests.run_as('authenticated', 'strategist@hm.test', $$ update public.leads set owner_id = tests.uid('m3@hm.test') where company_name = 'Beta Homes' $$),
  1::bigint, 'L11 a strategist reassigns the lead');
select is((select sourced_by from public.leads where company_name = 'Beta Homes'), tests.uid('m3@hm.test'), 'L11 reassignment keeps the original source');
select is(tests.value_as('authenticated', 'm2@hm.test', 'select count(*) from public.leads'), '0', 'L11 the previous owner loses access');
select is(tests.value_as('authenticated', 'm3@hm.test', 'select count(*) from public.leads'), '1', 'L11 the new owner gains access');
select ok(exists (select 1 from public.lead_activities where lead_id = tests.lead('Beta Homes') and kind = 'owner_changed' and actor_id = tests.uid('strategist@hm.test')),
  'L11 the ownership change is on the timeline');

-- ---------------------------------------------------------------------------------------------------
-- C. Collaborators
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'm3@hm.test', $$ insert into public.lead_collaborators (lead_id, user_id) values (tests.lead('Beta Homes'), tests.uid('m1@hm.test')) $$),
  1::bigint, 'C1 the owner adds a collaborator');
select is((select added_by from public.lead_collaborators where user_id = tests.uid('m1@hm.test')), tests.uid('m3@hm.test'), 'C1 added_by is the caller');
select is(tests.value_as('authenticated', 'm1@hm.test', 'select count(*) from public.leads'), '2', 'C2 a collaborator sees the lead');
select is(
  tests.run_as('authenticated', 'm1@hm.test', $$ update public.leads set notes = 'Prefers WhatsApp' where company_name = 'Beta Homes' $$),
  1::bigint, 'C3 a collaborator can edit lead details');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ update public.leads set archived_at = now() where company_name = 'Beta Homes' $q$) $$,
  '42501', 'Only the lead owner, admins and strategists can archive or restore a lead', 'C4 a collaborator cannot archive');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ insert into public.lead_collaborators (lead_id, user_id) values (tests.lead('Beta Homes'), tests.uid('m2@hm.test')) $q$) $$,
  '42501', null, 'C5 a collaborator cannot add collaborators');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm3@hm.test', $q$ insert into public.lead_collaborators (lead_id, user_id) values (tests.lead('Beta Homes'), tests.uid('m3@hm.test')) $q$) $$,
  '23514', 'The lead owner is already responsible for this lead', 'C6 the owner is not added as a collaborator');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm3@hm.test', $q$ insert into public.lead_collaborators (lead_id, user_id) values (tests.lead('Beta Homes'), tests.uid('pending@hm.test')) $q$) $$,
  '23514', 'Collaborators must be active team members', 'C7 only active accounts can collaborate');

-- ---------------------------------------------------------------------------------------------------
-- P. Pipeline and stage history
-- ---------------------------------------------------------------------------------------------------
select results_eq(
  $$ select from_stage::text, to_stage::text, changed_by from public.lead_stage_history where lead_id = tests.lead('Alpha Realty') $$,
  $$ values (null::text, 'new'::text, tests.uid('m1@hm.test')) $$,
  'P1 creation records the initial stage');

select lives_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ select public.change_lead_stage(tests.lead('Alpha Realty'), 'contacted', 'Called the office') $q$) $$,
  'P2 the owner moves a lead to the next stage');
select results_eq(
  $$ select from_stage::text, to_stage::text, changed_by, note from public.lead_stage_history where lead_id = tests.lead('Alpha Realty') and from_stage is not null $$,
  $$ values ('new'::text, 'contacted'::text, tests.uid('m1@hm.test'), 'Called the office'::text) $$,
  'P2 the change is recorded with who, from, to and the note');

select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ insert into public.lead_stage_history (lead_id, to_stage) values (tests.lead('Alpha Realty'), 'won') $q$) $$,
  '42501', 'permission denied for table lead_stage_history', 'P3 stage history cannot be written by users');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ delete from public.lead_stage_history $q$) $$,
  '42501', 'permission denied for table lead_stage_history', 'P3 stage history cannot be deleted');

select throws_ok(
  $$ select tests.run_as('authenticated', 'm2@hm.test', $q$ select public.change_lead_stage(tests.lead('Alpha Realty'), 'won') $q$) $$,
  'P0002', 'Lead not found', 'P4 a user without access cannot change the stage');

select lives_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ select public.change_lead_stage(tests.lead('Alpha Realty'), 'lost', 'Chose another agency') $q$) $$,
  'P5 a lead can be marked lost with a reason');
select is((select lost_reason from public.leads where company_name = 'Alpha Realty'), 'Chose another agency', 'P5 the loss reason is kept on the lead');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ select public.change_lead_stage(tests.lead('Alpha Realty'), 'interested') $q$) $$,
  '42501', 'Only admins and strategists can reopen a won or lost lead', 'P6 a member cannot reopen a lost lead');
select lives_ok(
  $$ select tests.run_as('authenticated', 'strategist@hm.test', $q$ select public.change_lead_stage(tests.lead('Alpha Realty'), 'interested', 'Back in talks') $q$) $$,
  'P6 a strategist can reopen it');
select is((select lost_reason from public.leads where company_name = 'Alpha Realty'), null, 'P6 reopening clears the loss reason');

select lives_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ select public.change_lead_stage(tests.lead('Alpha Realty'), 'won') $q$) $$,
  'P7 the owner marks the lead won');
select is((select contract_confirmed_at from public.leads where company_name = 'Alpha Realty'), null, 'P7 won does not confirm a contract');
select throws_ok(
  $$ select tests.run_as('authenticated', 'strategist@hm.test', $q$ update public.leads set contract_confirmed_at = now() where company_name = 'Alpha Realty' $q$) $$,
  '42501', 'Only administrators can confirm a contract', 'P8 a strategist cannot confirm a contract');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.leads set contract_confirmed_at = now() where company_name = 'Beta Homes' $q$) $$,
  '23514', 'Only a won lead can have its contract confirmed', 'P8 a contract needs a won lead');
select is(
  tests.run_as('authenticated', 'admin@hm.test', $$ update public.leads set contract_confirmed_at = now() where company_name = 'Alpha Realty' $$),
  1::bigint, 'P9 an admin confirms the contract of a won lead');
select is((select contract_confirmed_by from public.leads where company_name = 'Alpha Realty'), tests.uid('admin@hm.test'), 'P9 the confirming admin is recorded');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ select public.change_lead_stage(tests.lead('Alpha Realty'), 'negotiation') $q$) $$,
  '42501', 'The stage of a lead with a confirmed contract cannot change', 'P9 a confirmed lead stays won');

select is(
  tests.value_as('authenticated', 'm3@hm.test', $$ select string_agg(stage || ':' || total, ',') from public.lead_stage_counts() $$),
  'new:1', 'P10 stage counts include only leads the caller can see');
select is(
  tests.value_as('authenticated', 'strategist@hm.test', $$ select string_agg(stage || ':' || total, ',' order by stage) from public.lead_stage_counts() $$),
  'new:1,won:1', 'P10 a manager counts every lead');

-- ---------------------------------------------------------------------------------------------------
-- F. Follow-ups
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'm3@hm.test',
    $$ insert into public.follow_ups (lead_id, title, type, due_at, assigned_to) values (tests.lead('Beta Homes'), 'Send proposal', 'email', '2030-01-10 09:00+03', tests.uid('m1@hm.test')) $$),
  1::bigint, 'F1 the owner assigns a follow-up to a collaborator');
select results_eq(
  $$ select created_by, assigned_to, status::text from public.follow_ups where title = 'Send proposal' $$,
  $$ values (tests.uid('m3@hm.test'), tests.uid('m1@hm.test'), 'pending'::text) $$,
  'F1 creator stamped, assignee kept, starts pending');
select is((select next_follow_up_at from public.leads where company_name = 'Beta Homes'), '2030-01-10 09:00+03'::timestamptz, 'F1 the lead shows its next follow-up');

select throws_ok(
  $$ select tests.run_as('authenticated', 'm3@hm.test', $q$ insert into public.follow_ups (lead_id, title, due_at, assigned_to) values (tests.lead('Beta Homes'), 'X', now(), tests.uid('m2@hm.test')) $q$) $$,
  '23514', 'The assignee does not have access to this lead', 'F2 a follow-up cannot be assigned to someone without access to the lead');
select is(
  tests.run_as('authenticated', 'm3@hm.test',
    $$ insert into public.follow_ups (lead_id, title, due_at, assigned_to) values (tests.lead('Beta Homes'), 'Strategy call', '2030-01-05 09:00+03', tests.uid('strategist@hm.test')) $$),
  1::bigint, 'F3 it can be assigned to a manager, who sees every lead');
select is((select next_follow_up_at from public.leads where company_name = 'Beta Homes'), '2030-01-05 09:00+03'::timestamptz, 'F3 next follow-up is the earliest open one');

select is(
  tests.run_as('authenticated', 'm1@hm.test', $$ update public.follow_ups set status = 'in_progress' where title = 'Send proposal' $$),
  1::bigint, 'F4 the assignee updates the status');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ update public.follow_ups set due_at = due_at + interval '1 day' where title = 'Send proposal' $q$) $$,
  '42501', 'You can only change the status of a follow-up assigned to you', 'F5 the assignee cannot change the due date');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ update public.follow_ups set assigned_to = tests.uid('m3@hm.test') where title = 'Send proposal' $q$) $$,
  '42501', 'You can only change the status of a follow-up assigned to you', 'F5 the assignee cannot reassign');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ update public.follow_ups set status = 'completed' where title = 'Strategy call' $q$) $$,
  '42501', 'Only the assignee or a manager of this lead can update this follow-up', 'F6 a collaborator cannot update someone else''s follow-up');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ update public.follow_ups set created_by = tests.uid('m1@hm.test') $q$) $$,
  '42501', 'permission denied for table follow_ups', 'F6 created_by cannot be written');

select is(tests.value_as('authenticated', 'm2@hm.test', 'select count(*) from public.follow_ups'), '0', 'F7 a user without access sees no follow-ups');
select is(
  tests.run_as('authenticated', 'm2@hm.test', $$ update public.follow_ups set status = 'cancelled' $$),
  0::bigint, 'F7 and cannot update them');

select is(
  tests.run_as('authenticated', 'm1@hm.test', $$ update public.follow_ups set status = 'completed' where title = 'Send proposal' $$),
  1::bigint, 'F8 the assignee completes the follow-up');
select results_eq(
  $$ select completed_by, completed_at is not null from public.follow_ups where title = 'Send proposal' $$,
  $$ values (tests.uid('m1@hm.test'), true) $$,
  'F8 completion is stamped');
select tests.run_as('authenticated', 'm1@hm.test', $$ update public.follow_ups set status = 'in_progress' where title = 'Send proposal' $$);
select tests.run_as('authenticated', 'm1@hm.test', $$ update public.follow_ups set status = 'completed' where title = 'Send proposal' $$);
select is(
  (select count(*)::int from public.lead_activities where kind = 'follow_up_completed' and body = 'Send proposal'),
  1, 'F9 completing again does not duplicate the timeline entry');

select tests.run_as('authenticated', 'm3@hm.test', $$ insert into public.lead_collaborators (lead_id, user_id) values (tests.lead('Beta Homes'), tests.uid('pm@hm.test')) $$);
select is(
  tests.run_as('authenticated', 'pm@hm.test', $$ update public.follow_ups set assigned_to = tests.uid('m3@hm.test'), priority = 'high' where title = 'Strategy call' $$),
  1::bigint, 'F10 a project manager on the lead can reassign and edit follow-ups');
select is(
  tests.run_as('authenticated', 'strategist@hm.test', $$ update public.follow_ups set due_at = '2030-02-01 09:00+03' where title = 'Strategy call' $$),
  1::bigint, 'F10 a manager can edit any follow-up');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ delete from public.follow_ups $q$) $$,
  '42501', 'permission denied for table follow_ups', 'F11 follow-ups cannot be deleted (cancel instead)');

-- ---------------------------------------------------------------------------------------------------
-- A. Activity timeline
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'm1@hm.test', $$ insert into public.lead_activities (lead_id, kind, body) values (tests.lead('Beta Homes'), 'note', ' Met at Cityscape ') $$),
  1::bigint, 'A1 a user with access adds a note');
select results_eq(
  $$ select actor_id, body from public.lead_activities where kind = 'note' $$,
  $$ values (tests.uid('m1@hm.test'), 'Met at Cityscape'::text) $$,
  'A1 the note is attributed to the caller');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ insert into public.lead_activities (lead_id, kind, body) values (tests.lead('Beta Homes'), 'contract_confirmed', 'x') $q$) $$,
  '42501', null, 'A2 users cannot write system activity');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm2@hm.test', $q$ insert into public.lead_activities (lead_id, kind, body) values (tests.lead('Beta Homes'), 'note', 'x') $q$) $$,
  '42501', null, 'A3 no notes on leads without access');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ insert into public.lead_activities (lead_id, kind, body, actor_id) values (tests.lead('Beta Homes'), 'note', 'x', tests.uid('admin@hm.test')) $q$) $$,
  '42501', 'permission denied for table lead_activities', 'A4 the author cannot be spoofed');
select is(tests.value_as('authenticated', 'm2@hm.test', 'select count(*) from public.lead_activities'), '0', 'A5 activity is visible only with access to the lead');

-- ---------------------------------------------------------------------------------------------------
-- S. Search, archive, deactivation
-- ---------------------------------------------------------------------------------------------------
select is(tests.value_as('authenticated', 'admin@hm.test', $$ select string_agg(company_name, ',') from public.leads where search_text like '%jeddah%' $$), 'Beta Homes', 'S1 search matches the city');
select is(tests.value_as('authenticated', 'admin@hm.test', $$ select string_agg(company_name, ',') from public.leads where search_text like '%sara@beta%' $$), 'Beta Homes', 'S1 search matches the email');
select is(tests.value_as('authenticated', 'm2@hm.test', $$ select count(*) from public.leads where search_text like '%beta%' $$), '0', 'S2 search never returns leads without access');

select is(
  tests.run_as('authenticated', 'm3@hm.test', $$ update public.leads set archived_at = now() where company_name = 'Beta Homes' $$),
  1::bigint, 'S3 the owner archives the lead');
select results_eq(
  $$ select archived_by, archived_at is not null from public.leads where company_name = 'Beta Homes' $$,
  $$ values (tests.uid('m3@hm.test'), true) $$, 'S3 archive is stamped with the caller');
select is(tests.value_as('authenticated', 'm3@hm.test', 'select count(*) from public.lead_stage_counts()'), '0', 'S3 archived leads drop out of stage counts');
select is(
  tests.run_as('authenticated', 'm3@hm.test', $$ update public.leads set archived_at = null where company_name = 'Beta Homes' $$),
  1::bigint, 'S4 and restores it');

update public.profiles set status = 'deactivated' where email = 'm1@hm.test';
select is(tests.value_as('authenticated', 'm1@hm.test', 'select count(*) from public.leads'), '0', 'S5 a deactivated account loses access to its leads');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm3@hm.test', $q$ insert into public.follow_ups (lead_id, title, due_at, assigned_to) values (tests.lead('Beta Homes'), 'X', now(), tests.uid('m1@hm.test')) $q$) $$,
  '23514', 'The assignee does not have access to this lead', 'S5 and cannot be assigned new follow-ups');

select * from finish();
rollback;
