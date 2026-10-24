-- HouseMedia CRM — behavioural tests for accounts, roles, invitations and the last-admin guard.
-- Local database only. Runs in one transaction that is always rolled back: the test users, the bootstrap
-- record and every other change disappear at the end, and an error aborts (and rolls back) the run.
--
-- Requires an empty team (no bootstrap record, no admin), as on a fresh local database.
--
-- Requests are simulated the way PostgREST runs them: `role` is switched to the API role and
-- request.jwt.claims carries {role, sub}. Statements without that run as a trusted session (postgres,
-- no JWT), like the SQL editor or the Auth server's triggers.
--
-- Not covered here (see the report): expired invitations (now() is fixed inside one transaction and the
-- expiry CHECK forbids back-dating), the REPEATABLE READ refusal, concurrency, and the Auth server's own
-- connection role (supabase_auth_admin cannot be assumed from a test session).

begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ---------------------------------------------------------------------------------------------------
-- Test helpers (created inside this transaction, rolled back with it)
-- ---------------------------------------------------------------------------------------------------
create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

-- A new auth user, inserted as the Auth server would; the auth triggers create the profile.
create function tests.create_user(user_email text, confirmed boolean default false, anonymous boolean default false)
returns uuid
language plpgsql
as $$
declare
  new_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, aud, role, email, email_confirmed_at, is_anonymous, raw_user_meta_data)
  values (new_id, 'authenticated', 'authenticated', user_email,
          case when confirmed then now() end, anonymous,
          jsonb_build_object('full_name', 'Test ' || user_email));
  return new_id;
end;
$$;

-- The invitee opens the link: the Auth server sets email_confirmed_at.
create function tests.confirm_email(user_email text)
returns void
language sql
as $$
  update auth.users set email_confirmed_at = now() where email = user_email;
$$;

-- Id of a profile by email. SECURITY DEFINER so it can be used inside statements run as an API role.
create function tests.uid(user_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.profiles where email = user_email;
$$;
grant execute on function tests.uid(text) to anon, authenticated, service_role;

create function tests.become(api_role text, user_email text, with_claims boolean)
returns void
language plpgsql
as $$
begin
  if with_claims then
    perform set_config('request.jwt.claims',
      json_build_object('role', api_role, 'sub', tests.uid(user_email))::text, true);
  else
    perform set_config('request.jwt.claims', '', true);
  end if;
  perform set_config('role', api_role, true);
end;
$$;

create function tests.reset_session()
returns void
language plpgsql
as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end;
$$;
-- Called after the switch to an API role. New functions no longer get EXECUTE for PUBLIC (migration 8).
grant execute on function tests.reset_session() to anon, authenticated, service_role;

-- Run a write as an API role (user_email null = no user, e.g. the secret key). Returns rows affected.
-- If the statement fails, the caller's exception block (throws_ok) also rolls back the role switch.
create function tests.run_as(api_role text, user_email text, statement text)
returns bigint
language plpgsql
as $$
declare
  affected bigint;
begin
  perform tests.become(api_role, user_email, true);
  execute statement;
  get diagnostics affected = row_count;
  perform tests.reset_session();
  return affected;
end;
$$;

-- Evaluate a single-value query as an API role.
create function tests.value_as(api_role text, user_email text, query text, with_claims boolean default true)
returns text
language plpgsql
as $$
declare
  result text;
begin
  perform tests.become(api_role, user_email, with_claims);
  execute query into result;
  perform tests.reset_session();
  return result;
end;
$$;

create function tests.status(user_email text)
returns text
language sql
stable
as $$
  select status::text from public.profiles where email = user_email;
$$;

create function tests.roles(user_email text)
returns text[]
language sql
stable
as $$
  select coalesce(array_agg(r.role::text order by r.role::text), '{}')
  from public.user_roles r
  where r.user_id = tests.uid(user_email);
$$;

-- ---------------------------------------------------------------------------------------------------
-- Preconditions
-- ---------------------------------------------------------------------------------------------------
select ok(not exists (select 1 from private.bootstrap_state), 'precondition: first admin not bootstrapped yet');
select ok(not exists (select 1 from public.user_roles where role = 'admin'), 'precondition: no admin exists');
select is(current_setting('transaction_isolation'), 'read committed', 'precondition: READ COMMITTED');

-- ---------------------------------------------------------------------------------------------------
-- A. New auth users and the first-admin bootstrap
-- ---------------------------------------------------------------------------------------------------
select isnt(tests.create_user('owner@hm.test', confirmed => true), null, 'A1 owner auth user created');
select is(tests.status('owner@hm.test'), 'pending', 'A1 a new account starts pending');
select is(tests.roles('owner@hm.test'), array['member'], 'A1 a new account gets only the member role');

select throws_ok(
  $$ select tests.create_user('anon@hm.test', anonymous => true) $$,
  '42501', 'HouseMedia does not allow anonymous accounts',
  'A2 anonymous auth users are rejected'
);

select throws_ok(
  $$ select tests.value_as('authenticated', 'owner@hm.test', $q$ select private.bootstrap_first_admin('owner@hm.test') $q$) $$,
  '42501', 'permission denied for function bootstrap_first_admin',
  'A3 authenticated cannot execute bootstrap_first_admin'
);

-- A request that reached the function through some SECURITY DEFINER path still carries its JWT.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select throws_ok(
  $$ select private.bootstrap_first_admin('owner@hm.test') $$,
  '42501', 'bootstrap_first_admin can only be run from the SQL editor as the database owner',
  'A4 bootstrap refuses any session carrying a JWT (e.g. the secret key)'
);
select tests.reset_session();

select is(private.bootstrap_first_admin(' OWNER@hm.test '), tests.uid('owner@hm.test'), 'A5 bootstrap returns the owner id');
select is(tests.status('owner@hm.test'), 'active', 'A5 owner is active');
select is(tests.roles('owner@hm.test'), array['admin', 'member', 'strategist'], 'A5 owner is admin + strategist');

select throws_ok(
  $$ select private.bootstrap_first_admin('owner@hm.test') $$,
  'P0001', 'The first administrator has already been bootstrapped. This can only happen once; further admins are granted in the app.',
  'A6 bootstrap can only run once'
);

-- ---------------------------------------------------------------------------------------------------
-- B. Invitations: creation, acceptance, revocation
-- ---------------------------------------------------------------------------------------------------
select is(
  tests.run_as('authenticated', 'owner@hm.test',
    $$ insert into public.account_invitations (email) values ('  Member@HM.test ') $$),
  1::bigint, 'B1 an active admin can invite');

select results_eq(
  $$ select email, invited_by, accepted_at is null and revoked_at is null from public.account_invitations $$,
  $$ values ('member@hm.test'::text, tests.uid('owner@hm.test'), true) $$,
  'B2 invitation email is normalised, invited_by is the caller, invitation is open'
);

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ insert into public.account_invitations (email) values ('member@hm.test') $q$) $$,
  '23505', 'duplicate key value violates unique constraint "account_invitations_one_open_per_email"',
  'B3 only one open invitation per email'
);

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ insert into public.account_invitations (email, invited_by) values ('x@hm.test', tests.uid('owner@hm.test')) $q$) $$,
  '42501', 'permission denied for table account_invitations',
  'B4 the caller cannot choose invited_by'
);

select isnt(tests.create_user('member@hm.test'), null, 'B5 invitee auth user created (unconfirmed)');
select is(tests.status('member@hm.test'), 'pending', 'B5 invitee is pending before confirming');
select is((select invited_by from public.profiles where email = 'member@hm.test'), tests.uid('owner@hm.test'), 'B5 invited_by provenance recorded');

select tests.confirm_email('member@hm.test');
select is(tests.status('member@hm.test'), 'active', 'B6 confirming the invited email activates the account');
select is((select activated_by from public.profiles where email = 'member@hm.test'), tests.uid('owner@hm.test'), 'B6 activated_by is the inviter');
select is(
  (select accepted_user_id from public.account_invitations where email = 'member@hm.test'),
  tests.uid('member@hm.test'), 'B6 invitation marked accepted by the invitee');

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ update public.account_invitations set revoked_at = now() where email = 'member@hm.test' $q$) $$,
  '42501', 'This invitation is already closed',
  'B7 an accepted invitation cannot be revoked'
);

select is(tests.value_as('authenticated', 'member@hm.test', 'select count(*) from public.account_invitations'), '0', 'B8 a non-admin sees no invitations');
select is(tests.value_as('authenticated', 'owner@hm.test', 'select count(*) from public.account_invitations'), '1', 'B8 an admin sees invitations');

select throws_ok(
  $$ select tests.run_as('authenticated', 'member@hm.test', $q$ insert into public.account_invitations (email) values ('x@hm.test') $q$) $$,
  '42501', 'Only active administrators can invite team members',
  'B9 a non-admin cannot invite'
);

select throws_ok(
  $$ select tests.run_as('service_role', null, $q$ insert into public.account_invitations (email) values ('x@hm.test') $q$) $$,
  '42501', 'permission denied for table account_invitations',
  'B10 the secret key (service_role) cannot invite'
);

-- Revocation
select tests.run_as('authenticated', 'owner@hm.test', $$ insert into public.account_invitations (email) values ('revoked@hm.test') $$);

select is(
  tests.run_as('authenticated', 'member@hm.test',
    $$ update public.account_invitations set revoked_at = now() where email = 'revoked@hm.test' $$),
  0::bigint, 'B11 a non-admin cannot revoke an invitation');

select is(
  tests.run_as('authenticated', 'owner@hm.test',
    $$ update public.account_invitations set revoked_at = now() where email = 'revoked@hm.test' $$),
  1::bigint, 'B11 an admin can revoke an invitation');

select is((select revoked_by from public.account_invitations where email = 'revoked@hm.test'), tests.uid('owner@hm.test'), 'B11 revoked_by is the revoking admin');

select tests.create_user('revoked@hm.test');
select tests.confirm_email('revoked@hm.test');
select is(tests.status('revoked@hm.test'), 'pending', 'B12 a revoked invitation does not activate the account');
select ok((select accepted_at is null from public.account_invitations where email = 'revoked@hm.test'), 'B12 a revoked invitation is not accepted');

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ update public.account_invitations set revoked_at = null where email = 'revoked@hm.test' $q$) $$,
  '42501', 'This invitation is already closed',
  'B13 a revoked invitation cannot be reopened'
);

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ delete from public.account_invitations $q$) $$,
  '42501', 'permission denied for table account_invitations',
  'B14 an admin cannot delete invitations'
);
select throws_ok(
  $$ delete from public.account_invitations $$,
  '42501', 'Invitations cannot be deleted; revoke them instead',
  'B14 even a trusted session cannot delete invitations'
);

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ update public.account_invitations set expires_at = now() + interval '20 days' $q$) $$,
  '42501', 'permission denied for table account_invitations',
  'B15 invitation details cannot be edited through the API'
);

-- An account created already confirmed (dashboard auto-confirm) is not activated by an open invitation.
select tests.run_as('authenticated', 'owner@hm.test', $$ insert into public.account_invitations (email) values ('autoconfirm@hm.test') $$);
select tests.create_user('autoconfirm@hm.test', confirmed => true);
select is(tests.status('autoconfirm@hm.test'), 'pending', 'B16 an account created already confirmed stays pending');
select ok(
  (select accepted_at is null and revoked_at is null from public.account_invitations where email = 'autoconfirm@hm.test'),
  'B16 its invitation stays open');

-- ---------------------------------------------------------------------------------------------------
-- C. Account status escalation
-- ---------------------------------------------------------------------------------------------------
select is(tests.value_as('authenticated', 'revoked@hm.test', 'select count(*) from public.profiles'), '1', 'C1 a pending user sees only their own profile');
select is(tests.value_as('authenticated', 'revoked@hm.test', 'select count(*) from public.user_roles'), '1', 'C1 a pending user sees only their own roles');

select is(
  tests.run_as('authenticated', 'revoked@hm.test', $$ update public.profiles set status = 'active' where id = tests.uid('revoked@hm.test') $$),
  0::bigint, 'C2 a pending user cannot activate themselves');
select is(tests.status('revoked@hm.test'), 'pending', 'C2 still pending');

select throws_ok(
  $$ select tests.run_as('authenticated', 'member@hm.test', $q$ update public.profiles set status = 'deactivated' where id = tests.uid('member@hm.test') $q$) $$,
  '42501', 'Only administrators can change account status',
  'C3 an active non-admin cannot change their own status'
);

select is(
  tests.run_as('authenticated', 'member@hm.test', $$ update public.profiles set status = 'active' where id = tests.uid('revoked@hm.test') $$),
  0::bigint, 'C4 an active non-admin cannot activate someone else');

select is(
  tests.run_as('authenticated', 'member@hm.test', $$ update public.profiles set full_name = 'Renamed', preferred_locale = 'ar' where id = tests.uid('member@hm.test') $$),
  1::bigint, 'C5 a user can change their own name and language');

select is(
  tests.run_as('authenticated', 'member@hm.test', $$ update public.profiles set full_name = 'Hacked' where id = tests.uid('owner@hm.test') $$),
  0::bigint, 'C5 a non-admin cannot change someone else''s name');

select throws_ok(
  $$ select tests.run_as('authenticated', 'member@hm.test', $q$ update public.profiles set email = 'x@hm.test' where id = tests.uid('member@hm.test') $q$) $$,
  '42501', 'permission denied for table profiles', 'C6 email cannot be changed through the API');

select throws_ok(
  $$ select tests.run_as('authenticated', 'member@hm.test', $q$ update public.profiles set activated_by = id where id = tests.uid('member@hm.test') $q$) $$,
  '42501', 'permission denied for table profiles', 'C7 activation metadata cannot be written through the API');

select throws_ok(
  $$ select tests.run_as('authenticated', 'member@hm.test', $q$ insert into public.profiles (id) values (gen_random_uuid()) $q$) $$,
  '42501', 'permission denied for table profiles', 'C8 profiles cannot be inserted through the API');

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ delete from public.profiles where id = tests.uid('autoconfirm@hm.test') $q$) $$,
  '42501', 'permission denied for table profiles', 'C8 profiles cannot be deleted through the API, even by an admin');

-- A request reaching a DELETE through a SECURITY DEFINER path (current_user = owner, JWT present).
select set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', tests.uid('owner@hm.test'))::text, true);
select throws_ok(
  $$ delete from public.profiles where email = 'autoconfirm@hm.test' $$,
  '42501', 'Accounts cannot be deleted; deactivate them instead',
  'C8 the delete guard also stops a request that bypasses grants'
);
select tests.reset_session();

select is(
  tests.run_as('authenticated', 'owner@hm.test', $$ update public.profiles set status = 'active' where id = tests.uid('revoked@hm.test') $$),
  1::bigint, 'C9 an admin can activate a pending account');
select is((select activated_by from public.profiles where email = 'revoked@hm.test'), tests.uid('owner@hm.test'), 'C9 activated_by is the acting admin');

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ update public.profiles set status = 'pending' where id = tests.uid('revoked@hm.test') $q$) $$,
  '22023', 'An account cannot be returned to pending',
  'C10 an account never returns to pending'
);

select is(
  tests.run_as('authenticated', 'owner@hm.test', $$ update public.profiles set status = 'deactivated' where id = tests.uid('revoked@hm.test') $$),
  1::bigint, 'C11 an admin can deactivate an account');
select results_eq(
  $$ select deactivated_by, deactivated_at is not null, activated_by from public.profiles where email = 'revoked@hm.test' $$,
  $$ values (tests.uid('owner@hm.test'), true, tests.uid('owner@hm.test')) $$,
  'C11 deactivation is stamped and activation history is kept'
);

select is(tests.value_as('authenticated', 'revoked@hm.test', 'select count(*) from public.profiles'), '1', 'C12 a deactivated user sees only their own profile');
select is(
  tests.run_as('authenticated', 'revoked@hm.test', $$ update public.profiles set full_name = 'Still here' where id = tests.uid('revoked@hm.test') $$),
  0::bigint, 'C12 a deactivated user cannot edit their profile');

select throws_ok(
  $$ select tests.value_as('anon', null, 'select count(*) from public.profiles') $$,
  '42501', 'permission denied for table profiles', 'C13 anon cannot read profiles');

select is(
  tests.value_as('service_role', null, 'select count(*) from public.profiles'),
  (select count(*)::text from public.profiles), 'C14 service_role can read every profile');
select throws_ok(
  $$ select tests.run_as('service_role', null, $q$ update public.profiles set status = 'active' $q$) $$,
  '42501', 'permission denied for table profiles', 'C14 service_role cannot update profiles');

-- ---------------------------------------------------------------------------------------------------
-- D. Role changes
-- ---------------------------------------------------------------------------------------------------
select throws_ok(
  $$ select tests.run_as('authenticated', 'member@hm.test', $q$ insert into public.user_roles (user_id, role) values (tests.uid('member@hm.test'), 'admin') $q$) $$,
  '42501', 'Only administrators can grant or revoke roles', 'D1 a non-admin cannot grant themselves admin');

select is(
  tests.run_as('authenticated', 'member@hm.test', $$ delete from public.user_roles where user_id = tests.uid('owner@hm.test') $$),
  0::bigint, 'D2 a non-admin cannot revoke roles');

select is(
  tests.run_as('authenticated', 'owner@hm.test', $$ insert into public.user_roles (user_id, role) values (tests.uid('member@hm.test'), 'project_manager') $$),
  1::bigint, 'D3 an admin can grant a role');
select is(
  (select granted_by from public.user_roles where user_id = tests.uid('member@hm.test') and role = 'project_manager'),
  tests.uid('owner@hm.test'), 'D3 granted_by is the acting admin');

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ insert into public.user_roles (user_id, role, granted_by) values (tests.uid('member@hm.test'), 'strategist', tests.uid('member@hm.test')) $q$) $$,
  '42501', 'permission denied for table user_roles', 'D4 the caller cannot choose granted_by');

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ update public.user_roles set role = 'admin' where user_id = tests.uid('member@hm.test') and role = 'project_manager' $q$) $$,
  '42501', 'permission denied for table user_roles', 'D5 role rows cannot be updated through the API');
select throws_ok(
  $$ update public.user_roles set role = 'strategist' where user_id = tests.uid('member@hm.test') and role = 'project_manager' $$,
  '42501', 'Role grants cannot be modified; revoke (delete) and grant (insert) instead',
  'D5 role rows cannot be updated even by a trusted session'
);

select is(
  tests.run_as('authenticated', 'owner@hm.test', $$ insert into public.user_roles (user_id, role) values (tests.uid('revoked@hm.test'), 'admin') $$),
  1::bigint, 'D6 an admin role can be granted to a deactivated account');
select is(
  tests.value_as('authenticated', 'revoked@hm.test', 'select private.is_admin()'),
  'false', 'D6 an admin role on a deactivated account grants nothing');
select throws_ok(
  $$ select tests.run_as('authenticated', 'revoked@hm.test', $q$ insert into public.account_invitations (email) values ('x@hm.test') $q$) $$,
  '42501', 'Only active administrators can invite team members', 'D6 a deactivated admin cannot invite');
select is(
  tests.run_as('authenticated', 'owner@hm.test', $$ delete from public.user_roles where user_id = tests.uid('revoked@hm.test') and role = 'admin' $$),
  1::bigint, 'D6 that role can be revoked again');

select is(
  tests.run_as('authenticated', 'owner@hm.test', $$ delete from public.user_roles where user_id = tests.uid('member@hm.test') and role = 'project_manager' $$),
  1::bigint, 'D7 an admin can revoke a role');

-- ---------------------------------------------------------------------------------------------------
-- E. Last-admin protection
-- ---------------------------------------------------------------------------------------------------
select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ delete from public.user_roles where user_id = tests.uid('owner@hm.test') and role = 'admin' $q$) $$,
  'P0001', 'Cannot remove the admin role from the last active administrator',
  'E1 the last admin cannot drop their admin role');

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ update public.profiles set status = 'deactivated' where id = tests.uid('owner@hm.test') $q$) $$,
  'P0001', 'Cannot deactivate the last active administrator',
  'E2 the last admin cannot deactivate themselves');

select throws_ok(
  $$ delete from public.user_roles where user_id = tests.uid('owner@hm.test') and role = 'admin' $$,
  'P0001', 'Cannot remove the admin role from the last active administrator',
  'E3 a trusted session cannot remove the last admin either');

select throws_ok(
  $$ truncate public.user_roles $$, '42501', 'TRUNCATE is not allowed on public.user_roles', 'E4 user_roles cannot be truncated');
select throws_ok(
  $$ truncate public.profiles cascade $$, '42501', 'TRUNCATE is not allowed on public.profiles', 'E4 profiles cannot be truncated');
select throws_ok(
  $$ truncate public.account_invitations $$, '42501', 'TRUNCATE is not allowed on public.account_invitations', 'E4 account_invitations cannot be truncated');

-- An invitation from an admin who stops being an admin before acceptance must not activate anyone.
select tests.run_as('authenticated', 'owner@hm.test', $$ insert into public.account_invitations (email) values ('late@hm.test') $$);
select tests.create_user('late@hm.test');

select tests.run_as('authenticated', 'owner@hm.test', $$ insert into public.user_roles (user_id, role) values (tests.uid('member@hm.test'), 'admin') $$);
select is(
  tests.run_as('authenticated', 'member@hm.test', $$ delete from public.user_roles where user_id = tests.uid('owner@hm.test') and role = 'admin' $$),
  1::bigint, 'E5 with a second active admin, an admin role can be revoked');

select throws_ok(
  $$ select tests.run_as('authenticated', 'member@hm.test', $q$ delete from public.user_roles where user_id = tests.uid('member@hm.test') and role = 'admin' $q$) $$,
  'P0001', 'Cannot remove the admin role from the last active administrator', 'E5 the new last admin cannot drop their admin role');
select throws_ok(
  $$ select tests.run_as('authenticated', 'member@hm.test', $q$ update public.profiles set status = 'deactivated' where id = tests.uid('member@hm.test') $q$) $$,
  'P0001', 'Cannot deactivate the last active administrator', 'E5 the new last admin cannot deactivate themselves');

select tests.confirm_email('late@hm.test');
select is(tests.status('late@hm.test'), 'pending', 'E6 an invitation from a former admin does not activate the account');
select ok(
  (select accepted_at is null from public.account_invitations where email = 'late@hm.test'),
  'E6 that invitation is not accepted');

select throws_ok(
  $$ select tests.run_as('authenticated', 'owner@hm.test', $q$ insert into public.account_invitations (email) values ('x@hm.test') $q$) $$,
  '42501', 'Only active administrators can invite team members', 'E7 a former admin can no longer invite');

-- ---------------------------------------------------------------------------------------------------
-- F. Current trust model (documents behaviour; see the report for the proposed allow-list design)
-- ---------------------------------------------------------------------------------------------------
select is(private.is_trusted_session(), true, 'F1 postgres without a JWT is trusted');

select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select is(private.is_trusted_session(), false, 'F2 postgres with a JWT (a definer function reached by a request) is untrusted');
select tests.reset_session();

select is(tests.value_as('authenticated', null, 'select private.is_trusted_session()::text', with_claims => false),
  'false', 'F3 authenticated is untrusted even with no JWT claims');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select is(private.is_trusted_session(), false, 'F4 a secret-key request reaching a definer function is untrusted');
select tests.reset_session();

-- ---------------------------------------------------------------------------------------------------
-- G. Profile visibility (migration 9). Fixtures now: owner = active non-admin, member = active admin,
--    revoked = deactivated, autoconfirm and late = pending.
-- ---------------------------------------------------------------------------------------------------
select results_eq(
  $$ select tests.status(e) from unnest(array['owner@hm.test', 'member@hm.test', 'revoked@hm.test', 'autoconfirm@hm.test', 'late@hm.test']) e $$,
  $$ values ('active'), ('active'), ('deactivated'), ('pending'), ('pending') $$,
  'G0 fixture statuses are as expected'
);
select is(tests.roles('owner@hm.test'), array['member', 'strategist'], 'G0 owner is no longer an admin');

select is(
  tests.value_as('authenticated', 'member@hm.test', 'select count(*) from public.profiles'),
  (select count(*)::text from public.profiles), 'G1 an admin reads every profile, pending included');

select is(
  tests.value_as('authenticated', 'owner@hm.test', $$ select string_agg(email, ',' order by email) from public.profiles $$),
  'member@hm.test,owner@hm.test,revoked@hm.test',
  'G2 an active non-admin reads active and deactivated profiles, not pending ones');

select is(
  tests.value_as('authenticated', 'owner@hm.test', $$ select count(*) from public.profiles where status = 'pending' $$),
  '0', 'G3 an active non-admin cannot read any pending profile');

select is(
  tests.value_as('authenticated', 'late@hm.test', $$ select string_agg(email, ',') from public.profiles $$),
  'late@hm.test', 'G4 a pending user reads only their own profile');

select is(
  tests.value_as('authenticated', 'revoked@hm.test', $$ select string_agg(email, ',') from public.profiles $$),
  'revoked@hm.test', 'G5 a deactivated user reads only their own profile');

select is(
  tests.value_as('authenticated', 'owner@hm.test', 'select count(*) from public.user_roles'),
  (select count(*)::text from public.user_roles), 'G6 user_roles visibility is unchanged (active users read all rows)');

select is(
  tests.run_as('authenticated', 'member@hm.test', $$ update public.profiles set status = 'active' where id = tests.uid('late@hm.test') $$),
  1::bigint, 'G7 an admin can still activate a pending account');
select is(
  tests.value_as('authenticated', 'owner@hm.test', $$ select count(*) from public.profiles where email = 'late@hm.test' $$),
  '1', 'G7 once active, the account is visible to the team');

-- ---------------------------------------------------------------------------------------------------
-- H. Auth email changes are copied to the profile (the real GoTrue path: supabase/tests/e2e)
-- ---------------------------------------------------------------------------------------------------
update auth.users set email = 'member-new@hm.test' where email = 'member@hm.test';
select is(
  (select p.email from public.profiles p join auth.users u on u.id = p.id where u.email = 'member-new@hm.test'),
  'member-new@hm.test', 'H1 an auth email change is copied to the profile');

select throws_ok(
  $$ update auth.users set email = 'OWNER@hm.test' where email = 'late@hm.test' $$,
  '23505', 'duplicate key value violates unique constraint "profiles_email_key"',
  'H2 an email change that collides (case-insensitively) with another profile is refused');

select * from finish();
rollback;
