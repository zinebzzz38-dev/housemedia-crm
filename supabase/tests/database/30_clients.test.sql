-- HouseMedia CRM — D-1 clients and lead conversion (design 08 rev. 4, §3.7, §5.2, §9.1–§9.3).
-- Rollback-only; run with supabase/tests/run-sql-tests.mjs.

begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

\ir _helpers.sql

select tests.create_active_user('admin@hm.test', array['admin']::public.app_role[]);
select tests.create_active_user('strategist@hm.test', array['strategist']::public.app_role[]);
select tests.create_active_user('pm@hm.test', array['project_manager']::public.app_role[]);
select tests.create_active_user('m1@hm.test');
select tests.create_active_user('exadmin@hm.test', array['admin']::public.app_role[]);
update public.profiles set status = 'deactivated' where email = 'exadmin@hm.test';

-- Leads are identified by tag (two fixtures share every field on purpose).
create table tests.fixtures (tag text primary key, id uuid not null);
create function tests.fx(fixture text) returns uuid language sql stable security definer set search_path = ''
  as $$ select id from tests.fixtures where tag = fixture $$;
grant execute on function tests.fx(text) to anon, authenticated, service_role;

create function tests.make_lead(fixture text, won boolean, confirmed boolean) returns uuid language plpgsql as $$
declare
  new_id uuid;
begin
  insert into public.leads (company_name, contact_name, email, phone, country_code, city, website, notes,
                            owner_id, created_by, sourced_by)
  values ('  Alpha Realty  ', 'Khalid', 'Khalid@Alpha.SA', '+966 50 000 0000', 'SA', 'Riyadh', 'alpha.example',
          'Sales note', tests.uid('strategist@hm.test'), tests.uid('strategist@hm.test'), tests.uid('strategist@hm.test'))
  returning id into new_id;
  if won then
    update public.leads set stage = 'won', contract_confirmed_at = case when confirmed then now() end where id = new_id;
  end if;
  insert into tests.fixtures values (fixture, new_id);
  return new_id;
end;
$$;

select tests.make_lead('rpc', true, true);
select tests.make_lead('direct', true, true);
select tests.make_lead('same-values', true, true);
select tests.make_lead('conflict', true, true);
select tests.make_lead('race', true, true);
select tests.make_lead('failing', true, true);
select tests.make_lead('open', false, false);
select tests.make_lead('unconfirmed', true, false);

create function tests.client_of(fixture text) returns uuid language sql stable security definer set search_path = ''
  as $$ select id from public.clients where source_lead_id = tests.fx(fixture) $$;
grant execute on function tests.client_of(text) to anon, authenticated, service_role;
create function tests.counts(fixture text) returns text language sql stable as $$
  select (select count(*) from public.clients where source_lead_id = tests.fx(fixture)) || '/' ||
         (select count(*) from public.client_private p join public.clients c on c.id = p.client_id
           where c.source_lead_id = tests.fx(fixture)) || '/' ||
         (select count(*) from public.lead_activities where lead_id = tests.fx(fixture) and kind = 'converted_to_client')
$$;

-- ---------------------------------------------------------------------------------------------------
-- T1 — RPC copies every field
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.value_as('authenticated', 'admin@hm.test', $$ select created::text from public.convert_lead_to_client(tests.fx('rpc')) $$),
  'true', 'T1 the RPC converts an eligible lead (created = true)');
select results_eq(
  $$ select name, city, country_code, website, status::text, created_by from public.clients where id = tests.client_of('rpc') $$,
  $$ values ('Alpha Realty'::text, 'Riyadh'::text, 'SA'::text, 'alpha.example'::text, 'active'::text, tests.uid('admin@hm.test')) $$,
  'T1 public fields are copied from the lead (name trimmed by the lead guard)');
select results_eq(
  $$ select contact_name, email, phone, notes, updated_by from public.client_private where client_id = tests.client_of('rpc') $$,
  $$ values ('Khalid'::text, 'khalid@alpha.sa'::text, '+966 50 000 0000'::text, null::text, tests.uid('admin@hm.test')) $$,
  'T1 contact name, email and phone are copied into client_private; sales notes are not');
select results_eq(
  $$ select actor_id, details ->> 'client_id' from public.lead_activities where lead_id = tests.fx('rpc') and kind = 'converted_to_client' $$,
  $$ values (tests.uid('admin@hm.test'), tests.client_of('rpc')::text) $$,
  'T1 exactly one converted_to_client activity, by the manager, pointing at the client');
select is(tests.counts('rpc'), '1/1/1', 'T1 one client, one private row, one activity');
select results_eq(
  $$ select stage::text, company_name, notes from public.leads where id = tests.fx('rpc') $$,
  $$ values ('won'::text, 'Alpha Realty'::text, 'Sales note'::text) $$,
  'T1 the lead itself is unchanged');

-- ---------------------------------------------------------------------------------------------------
-- T2 — a direct API conversion is identical
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'admin@hm.test', $$ insert into public.clients (source_lead_id) values (tests.fx('direct')) $$),
  1::bigint, 'T2 a manager inserts a linked client directly');
select results_eq(
  $$ select c.name, c.city, c.country_code, c.website, c.status::text, c.created_by, p.contact_name, p.email, p.phone, p.notes, p.updated_by
     from public.clients c join public.client_private p on p.client_id = c.id where c.id = tests.client_of('direct') $$,
  $$ select c.name, c.city, c.country_code, c.website, c.status::text, c.created_by, p.contact_name, p.email, p.phone, p.notes, p.updated_by
     from public.clients c join public.client_private p on p.client_id = c.id where c.id = tests.client_of('rpc') $$,
  'T2 the direct insert stores exactly the same public and private data as the RPC');
select results_eq(
  $$ select kind::text, actor_id from public.lead_activities where lead_id = tests.fx('direct') and kind = 'converted_to_client' $$,
  $$ select kind::text, actor_id from public.lead_activities where lead_id = tests.fx('rpc') and kind = 'converted_to_client' $$,
  'T2 and the same history entry');
select is(tests.counts('direct'), '1/1/1', 'T2 one client, one private row, one activity');
select is(
  tests.run_as('authenticated', 'admin@hm.test',
    $$ insert into public.clients (source_lead_id, name, city, country_code, website) values (tests.fx('same-values'), 'Alpha Realty', 'Riyadh', 'SA', 'alpha.example') $$),
  1::bigint, 'T2 a direct insert repeating the lead''s exact values is accepted');

-- ---------------------------------------------------------------------------------------------------
-- T3 — ineligible or nonexistent lead refused (RPC and direct), nothing created
-- ---------------------------------------------------------------------------------------------------
select throws_ok(
  $$ select tests.value_as('authenticated', 'admin@hm.test', $q$ select created::text from public.convert_lead_to_client(tests.fx('open')) $q$) $$,
  '23514', 'Only a won lead with a confirmed contract can become a client', 'T3 RPC refuses a lead that is not won');
select throws_ok(
  $$ select tests.value_as('authenticated', 'admin@hm.test', $q$ select created::text from public.convert_lead_to_client(tests.fx('unconfirmed')) $q$) $$,
  '23514', 'Only a won lead with a confirmed contract can become a client', 'T3 RPC refuses a won lead without a confirmed contract');
select throws_ok(
  $$ select tests.value_as('authenticated', 'admin@hm.test', $q$ select created::text from public.convert_lead_to_client(gen_random_uuid()) $q$) $$,
  '23514', 'Only a won lead with a confirmed contract can become a client', 'T3 RPC refuses a nonexistent lead');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (source_lead_id) values (tests.fx('open')) $q$) $$,
  '23514', 'Only a won lead with a confirmed contract can become a client', 'T3 direct insert refuses a lead that is not won');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (source_lead_id) values (tests.fx('unconfirmed')) $q$) $$,
  '23514', 'Only a won lead with a confirmed contract can become a client', 'T3 direct insert refuses a won lead without a confirmed contract');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (source_lead_id) values (gen_random_uuid()) $q$) $$,
  '23514', 'Only a won lead with a confirmed contract can become a client', 'T3 direct insert refuses a nonexistent lead');
select is(tests.counts('open') || ' ' || tests.counts('unconfirmed'), '0/0/0 0/0/0', 'T3 refusals leave no client, private row or activity');

-- ---------------------------------------------------------------------------------------------------
-- T4 — duplicates (concurrency is covered by supabase/tests/scratch/multi-session.e2e.mjs)
-- ---------------------------------------------------------------------------------------------------
select tests.value_as('authenticated', 'admin@hm.test', $$ select created::text from public.convert_lead_to_client(tests.fx('race')) $$);
select results_eq(
  $$ select tests.value_as('authenticated', 'admin@hm.test', $q$ select client_id || '|' || created from public.convert_lead_to_client(tests.fx('race')) $q$) $$,
  $$ values (tests.client_of('race') || '|false') $$,
  'T4 a second RPC call returns the existing client with created = false');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (source_lead_id) values (tests.fx('race')) $q$) $$,
  '23505', null, 'T4 a direct insert for an already converted lead is a unique violation');
select is(tests.counts('race'), '1/1/1', 'T4 still one client, one private row, one activity');
select is(
  tests.value_as('authenticated', 'admin@hm.test', $$ select client_id::text from public.convert_lead_to_client(tests.fx('rpc')) $$),
  tests.client_of('rpc')::text, 'T4 converting T1''s lead again returns T1''s client');
select is(tests.counts('rpc'), '1/1/1', 'T4 T1''s lead still has one client and one activity');

-- ---------------------------------------------------------------------------------------------------
-- T5 — a failed conversion leaves nothing behind
-- ---------------------------------------------------------------------------------------------------
create function tests.fail_conversion_activity() returns trigger language plpgsql as $$
begin
  if new.kind = 'converted_to_client' then raise exception 'forced failure'; end if;
  return new;
end;
$$;
create trigger zz_tests_fail_conversion before insert on public.lead_activities
  for each row execute function tests.fail_conversion_activity();

select throws_ok(
  $$ select tests.value_as('authenticated', 'admin@hm.test', $q$ select created::text from public.convert_lead_to_client(tests.fx('failing')) $q$) $$,
  'P0001', 'forced failure', 'T5 the RPC fails when the history entry cannot be written');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (source_lead_id) values (tests.fx('failing')) $q$) $$,
  'P0001', 'forced failure', 'T5 the direct insert fails the same way');
select is(tests.counts('failing'), '0/0/0', 'T5 no client, private row or activity remains');
drop trigger zz_tests_fail_conversion on public.lead_activities;
select is(
  tests.value_as('authenticated', 'admin@hm.test', $$ select created::text from public.convert_lead_to_client(tests.fx('failing')) $$),
  'true', 'T5 once the failure is gone, the same lead converts normally');

-- ---------------------------------------------------------------------------------------------------
-- T6 — no conflicting copied data; the link is immutable
-- ---------------------------------------------------------------------------------------------------
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (source_lead_id, name) values (tests.fx('conflict'), 'Other Name') $q$) $$,
  '23514', 'A client created from a lead takes its details from the lead', 'T6 a different name is refused');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (source_lead_id, city) values (tests.fx('conflict'), 'Jeddah') $q$) $$,
  '23514', 'A client created from a lead takes its details from the lead', 'T6 a different city is refused');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (source_lead_id, country_code) values (tests.fx('conflict'), 'AE') $q$) $$,
  '23514', 'A client created from a lead takes its details from the lead', 'T6 a different country is refused');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (source_lead_id, website) values (tests.fx('conflict'), 'https://other.example') $q$) $$,
  '23514', 'A client created from a lead takes its details from the lead', 'T6 a different website is refused');
select is(tests.counts('conflict'), '0/0/0', 'T6 refused conflicting inserts leave nothing');

select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.clients set source_lead_id = null where id = tests.client_of('rpc') $q$) $$,
  '42501', null, 'T6 the lead link cannot be cleared');
select tests.run_as('authenticated', 'admin@hm.test', $$ insert into public.clients (name) values ('Standalone Co') $$);
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.clients set source_lead_id = tests.fx('conflict') where name = 'Standalone Co' $q$) $$,
  '42501', null, 'T6 a standalone client cannot be linked afterwards');
select throws_ok(
  $$ update public.clients set source_lead_id = tests.fx('conflict') where name = 'Standalone Co' $$,
  '42501', 'This client field cannot be changed', 'T6 not even by a trusted session');

-- ---------------------------------------------------------------------------------------------------
-- T7 — who may create clients
-- ---------------------------------------------------------------------------------------------------
select results_eq(
  $$ select c.created_by, p.contact_name, p.email, p.phone, p.notes,
            (select count(*) from public.lead_activities a where a.details ->> 'client_id' = c.id::text)
     from public.clients c join public.client_private p on p.client_id = c.id where c.name = 'Standalone Co' $$,
  $$ values (tests.uid('admin@hm.test'), null::text, null::text, null::text, null::text, 0::bigint) $$,
  'T7 a standalone client gets an empty private row and no lead activity');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.clients (city) values ('Riyadh') $q$) $$,
  '23502', null, 'T7 a standalone client needs a name');

select throws_ok(
  $$ select tests.value_as('authenticated', 'strategist@hm.test', $q$ select created::text from public.convert_lead_to_client(tests.fx('unconfirmed')) $q$) $$,
  '42501', 'Only administrators can create clients', 'T7 a strategist cannot convert');
select throws_ok(
  $$ select tests.run_as('authenticated', 'pm@hm.test', $q$ insert into public.clients (name) values ('X') $q$) $$,
  '42501', 'Only administrators can create clients', 'T7 a project manager cannot create clients');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ insert into public.clients (name) values ('X') $q$) $$,
  '42501', 'Only administrators can create clients', 'T7 a member cannot create clients');
select throws_ok(
  $$ select tests.run_as('authenticated', 'exadmin@hm.test', $q$ insert into public.clients (name) values ('X') $q$) $$,
  '42501', 'Only administrators can create clients', 'T7 a deactivated admin cannot create clients');
select throws_ok(
  $$ select tests.value_as('anon', null, $q$ select created::text from public.convert_lead_to_client(tests.fx('unconfirmed')) $q$) $$,
  '42501', null, 'T7 anon cannot call the conversion');
select throws_ok(
  $$ select tests.run_as('service_role', null, $q$ insert into public.clients (name) values ('X') $q$) $$,
  '42501', null, 'T7 service_role cannot create clients');
select is((select count(*)::int from public.clients where name = 'X'), 0, 'T7 refused creations left nothing');

-- ---------------------------------------------------------------------------------------------------
-- §5.2 / §9.2 — client_private access per command (members get delivery access in D-2)
-- ---------------------------------------------------------------------------------------------------
select is(tests.value_as('authenticated', 'admin@hm.test', 'select count(*) from public.client_private'),
  (select count(*)::text from public.client_private), 'P1 a manager reads every private row');
select is(
  tests.run_as('authenticated', 'admin@hm.test',
    $$ update public.client_private set contact_name = 'Sara', email = ' Sara@Alpha.SA ', notes = 'Prefers WhatsApp' where client_id = tests.client_of('rpc') $$),
  1::bigint, 'P2 a manager updates contact details');
select results_eq(
  $$ select email, updated_by from public.client_private where client_id = tests.client_of('rpc') $$,
  $$ values ('sara@alpha.sa'::text, tests.uid('admin@hm.test')) $$, 'P2 email normalised and updated_by stamped');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ insert into public.client_private (client_id) values (tests.client_of('rpc')) $q$) $$,
  '42501', 'permission denied for table client_private', 'P3 nobody inserts private rows, not even a manager');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ delete from public.client_private $q$) $$,
  '42501', 'permission denied for table client_private', 'P3 nobody deletes private rows');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.client_private set client_id = tests.client_of('direct') where client_id = tests.client_of('rpc') $q$) $$,
  '42501', 'permission denied for table client_private', 'P3 client_id cannot be changed');

select is(tests.value_as('authenticated', 'm1@hm.test', 'select count(*) from public.client_private'), '0', 'P4 a member reads no private rows');
select is(tests.value_as('authenticated', 'm1@hm.test', 'select count(*) from public.clients'), '0', 'P4 a member without tasks sees no clients');
select is(tests.value_as('authenticated', 'strategist@hm.test', 'select count(*) from public.client_private'), '0', 'P4 a strategist reads no private rows');
select is(tests.value_as('authenticated', 'pm@hm.test', 'select count(*) from public.clients'), '0', 'P4 a project manager sees no clients');
select is(
  tests.run_as('authenticated', 'm1@hm.test', $$ update public.client_private set notes = 'x' $$),
  0::bigint, 'P5 a member''s update of private rows affects nothing');
select throws_ok(
  $$ select tests.run_as('authenticated', 'm1@hm.test', $q$ delete from public.client_private $q$) $$,
  '42501', 'permission denied for table client_private', 'P5 a member cannot delete private rows');
select throws_ok($$ select tests.value_as('anon', null, 'select count(*) from public.client_private') $$, '42501', null, 'P6 anon cannot read private rows');
select is(tests.value_as('service_role', null, 'select count(*) from public.client_private'),
  (select count(*)::text from public.client_private), 'P6 service_role reads (server-side only)');
select throws_ok(
  $$ select tests.run_as('service_role', null, $q$ update public.client_private set notes = 'x' $q$) $$,
  '42501', null, 'P6 service_role cannot write private rows');

-- ---------------------------------------------------------------------------------------------------
-- Archive and edit rules on clients
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'admin@hm.test', $$ update public.clients set archived_at = now() where name = 'Standalone Co' $$),
  1::bigint, 'A1 a manager archives a client');
select is((select archived_by from public.clients where name = 'Standalone Co'), tests.uid('admin@hm.test'), 'A1 archived_by stamped');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ update public.clients set city = 'Dammam' where name = 'Standalone Co' $q$) $$,
  '42501', 'An archived client cannot be edited; restore it first', 'A2 an archived client is read-only');
select is(
  tests.run_as('authenticated', 'admin@hm.test', $$ update public.clients set archived_at = null where name = 'Standalone Co' $$),
  1::bigint, 'A3 and can be restored');
select throws_ok(
  $$ select tests.run_as('authenticated', 'admin@hm.test', $q$ delete from public.clients $q$) $$,
  '42501', 'permission denied for table clients', 'A4 clients cannot be deleted');
select throws_ok($$ truncate public.clients cascade $$, '42501', null, 'A4 clients cannot be truncated');
select is(
  tests.run_as('authenticated', 'strategist@hm.test', $$ update public.clients set city = 'x' $$),
  0::bigint, 'A5 a strategist cannot edit clients');

select * from finish();
rollback;
