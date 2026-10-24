-- Shared test helpers, included with `\ir _helpers.sql` inside a test's transaction (rolled back with it).
-- Requests are simulated the way PostgREST runs them: `role` is the API role and request.jwt.claims carries
-- {role, sub}. Without that, statements run as a trusted session (postgres, no JWT).

create schema tests;
grant usage on schema tests to anon, authenticated, service_role;

create function tests.create_user(user_email text, confirmed boolean default true)
returns uuid
language plpgsql
as $$
declare
  new_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, aud, role, email, email_confirmed_at, raw_user_meta_data)
  values (new_id, 'authenticated', 'authenticated', user_email, case when confirmed then now() end,
          jsonb_build_object('full_name', 'Test ' || split_part(user_email, '@', 1)));
  return new_id;
end;
$$;

-- An active account with the given roles, set up by a trusted session (fixture only).
create function tests.create_active_user(user_email text, extra_roles public.app_role[] default '{}')
returns uuid
language plpgsql
as $$
declare
  new_id uuid := tests.create_user(user_email);
begin
  update public.profiles set status = 'active' where id = new_id;
  insert into public.user_roles (user_id, role)
  select new_id, r from unnest(extra_roles) r
  on conflict do nothing;
  return new_id;
end;
$$;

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

create function tests.lead(name text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.leads where company_name = name;
$$;
grant execute on function tests.lead(text) to anon, authenticated, service_role;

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
grant execute on function tests.reset_session() to anon, authenticated, service_role;

-- Run a statement as an API role (user_email null = no user). Returns rows affected.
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
