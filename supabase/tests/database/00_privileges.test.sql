-- HouseMedia CRM — privilege and RLS configuration checks.
-- Local database only. Runs in one transaction that is always rolled back; nothing is committed.

begin;
create extension if not exists pgtap with schema extensions;
select * from no_plan();

-- ---------------------------------------------------------------------------------------------------
-- Default privileges (migration 8)
-- ---------------------------------------------------------------------------------------------------

select ok(
  exists (
    select 1 from pg_default_acl
    where defaclrole = 'postgres'::regrole and defaclnamespace = 0 and defaclobjtype = 'f'
  ),
  'postgres has a global default ACL for functions'
);

select ok(
  not exists (
    select 1
    from pg_default_acl d, aclexplode(d.defaclacl) a
    where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f'
      and a.grantee = 0
  ),
  'the global default ACL for functions created by postgres does not include PUBLIC'
);

-- A function created now in `private` (as the migration role) gets no EXECUTE for anyone but its owner.
create function private.zz_test_probe() returns integer language sql set search_path = '' as $$ select 1 $$;

select ok(not has_function_privilege('public', 'private.zz_test_probe()', 'EXECUTE'), 'new private function: PUBLIC cannot execute');
select ok(not has_function_privilege('anon', 'private.zz_test_probe()', 'EXECUTE'), 'new private function: anon cannot execute');
select ok(not has_function_privilege('authenticated', 'private.zz_test_probe()', 'EXECUTE'), 'new private function: authenticated cannot execute');
select ok(not has_function_privilege('service_role', 'private.zz_test_probe()', 'EXECUTE'), 'new private function: service_role cannot execute');
select ok(has_function_privilege('postgres', 'private.zz_test_probe()', 'EXECUTE'), 'new private function: owner can execute');

-- In `public`, Supabase's per-schema defaults still grant the API roles; only PUBLIC is gone.
create function public.zz_test_probe() returns integer language sql set search_path = '' as $$ select 1 $$;

select ok(not has_function_privilege('public', 'public.zz_test_probe()', 'EXECUTE'), 'new public function: PUBLIC cannot execute');
select ok(has_function_privilege('anon', 'public.zz_test_probe()', 'EXECUTE'), 'new public function: anon still can (Supabase per-schema default)');
select ok(has_function_privilege('authenticated', 'public.zz_test_probe()', 'EXECUTE'), 'new public function: authenticated still can (Supabase per-schema default)');
select ok(has_function_privilege('service_role', 'public.zz_test_probe()', 'EXECUTE'), 'new public function: service_role still can (Supabase per-schema default)');

drop function private.zz_test_probe();
drop function public.zz_test_probe();

-- ---------------------------------------------------------------------------------------------------
-- Existing functions in `private`
-- ---------------------------------------------------------------------------------------------------

select is_empty(
  $$
    select p.oid::regprocedure::text || ' -> ' || r.rolname
    from pg_proc p
    cross join (values ('public'), ('anon'), ('service_role')) as r (rolname)
    where p.pronamespace = 'private'::regnamespace
      and has_function_privilege(r.rolname, p.oid, 'EXECUTE')
  $$,
  'no function in private is executable by PUBLIC, anon or service_role'
);

select set_eq(
  $$
    select p.proname::text
    from pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  $$,
  array['request_jwt_role', 'is_trusted_session', 'is_active_user', 'has_role', 'is_admin',
        'is_lead_manager', 'can_access_lead', 'user_can_access_lead', 'is_lead_owner', 'user_is_active',
        'can_manage_follow_up', 'is_delivery_manager', 'lead_conversion_source',
        'can_access_task', 'can_access_project', 'can_access_client', 'is_task_owner', 'task_input',
        'perform_task_action'],
  'authenticated can execute exactly the RLS helpers in private (account, lead and delivery access)'
);

select is_empty(
  $$
    select p.oid::regprocedure::text
    from pg_proc p
    where p.pronamespace = 'private'::regnamespace
      and (p.proconfig is null or not ('search_path=""' = any (p.proconfig)))
  $$,
  'every function in private pins search_path to empty'
);

-- ---------------------------------------------------------------------------------------------------
-- Schemas, tables, RLS
-- ---------------------------------------------------------------------------------------------------

select ok(not has_schema_privilege('anon', 'private', 'USAGE'), 'anon has no USAGE on private');
select ok(not has_schema_privilege('service_role', 'private', 'USAGE'), 'service_role has no USAGE on private');

select is_empty(
  $$
    select c.oid::regclass::text
    from pg_class c
    where c.oid in ('public.profiles'::regclass, 'public.user_roles'::regclass,
                    'public.account_invitations'::regclass, 'private.bootstrap_state'::regclass)
      and not c.relrowsecurity
  $$,
  'RLS is enabled on every account table'
);

select is_empty(
  $$
    select t || ' ' || p
    from unnest(array['public.profiles', 'public.user_roles', 'public.account_invitations']) t,
         unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
    where has_table_privilege('anon', t, p)
       or has_any_column_privilege('anon', t, case when p in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') then p else 'SELECT' end)
  $$,
  'anon has no privilege on any account table'
);

select is_empty(
  $$
    select t || ' ' || p
    from unnest(array['public.profiles', 'public.user_roles', 'public.account_invitations']) t,
         unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
    where has_table_privilege('service_role', t, p)
       or (p in ('INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege('service_role', t, p))
  $$,
  'service_role has no write privilege on any account table'
);

select is_empty(
  $$
    select 'private.bootstrap_state ' || r
    from unnest(array['public', 'anon', 'authenticated', 'service_role']) r
    where has_any_column_privilege(r, 'private.bootstrap_state', 'SELECT')
       or has_table_privilege(r, 'private.bootstrap_state', 'INSERT, UPDATE, DELETE, TRUNCATE')
  $$,
  'no API role has any privilege on private.bootstrap_state'
);

select * from finish();
rollback;
