-- HouseMedia CRM — Delivery D-1: clients (design: docs/product-audit/08-delivery-workflow-design.md, rev. 4)
--
--   * clients          — public client data (name, city, country, website, status, source lead)
--   * client_private   — contact person, email, phone, internal notes: delivery managers only
--   * conversion       — a won lead with a confirmed contract becomes a client exactly once. The database does all of
--                        it inside the single INSERT on clients (eligibility, copying public and private fields, the
--                        private row, one converted_to_client activity), so the RPC and a direct API insert produce
--                        identical results, atomically.
--
-- Delivery manager in v1 = active admin (D1). Members gain read access to the clients they work for in D-2.
-- Nothing is deleted through the API; TRUNCATE is refused.

alter type public.lead_activity_kind add value if not exists 'converted_to_client';

create type public.client_status as enum ('active', 'paused', 'former');

-- ---------------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------------

-- Copied columns use exactly the constraints of the matching leads columns, so any lead value can be copied.
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text,
  country_code text,
  website text,
  source_lead_id uuid unique references public.leads (id) on delete restrict,
  status public.client_status not null default 'active',
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  archived_by uuid references public.profiles (id) on delete restrict,

  constraint clients_name_length check (char_length(btrim(name)) between 1 and 200),
  constraint clients_city_length check (char_length(city) <= 100),
  constraint clients_country_code_format check (country_code ~ '^[A-Z]{2}$'),
  constraint clients_website_length check (char_length(website) <= 500),
  constraint clients_archive_consistent check (archived_by is null or archived_at is not null)
);

comment on table public.clients is 'Clients after a signed contract (or created directly). Contact data lives in client_private.';

create index clients_status_idx on public.clients (status) where archived_at is null;
create index clients_created_by_idx on public.clients (created_by);

-- Exactly one row per client, created only by the database (record_client_created).
create table public.client_private (
  client_id uuid primary key references public.clients (id) on delete restrict,
  contact_name text,
  email text,
  phone text,
  notes text,
  updated_by uuid references public.profiles (id) on delete restrict,
  updated_at timestamptz not null default now(),

  constraint client_private_contact_name_length check (char_length(contact_name) <= 200),
  constraint client_private_email_format check (email is null or (char_length(email) <= 320 and email like '%_@_%')),
  constraint client_private_phone_length check (char_length(phone) <= 40),
  constraint client_private_notes_length check (char_length(notes) <= 5000)
);

comment on table public.client_private is 'Client contact person, email, phone and internal notes. Delivery managers only.';

revoke all on table public.clients, public.client_private from public, anon, authenticated, service_role;
alter table public.clients enable row level security;
alter table public.client_private enable row level security;

-- ---------------------------------------------------------------------------------------------------
-- Helpers (SECURITY DEFINER, yes/no or minimal answers)
-- ---------------------------------------------------------------------------------------------------

create function private.is_delivery_manager()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin();
$$;

-- What a conversion needs to know about a lead: eligibility and the public fields to copy. Returns no row unless the
-- caller is a delivery manager (or a trusted local session), so it cannot be used to read leads otherwise.
create function private.lead_conversion_source(target_lead uuid)
returns table (eligible boolean, company_name text, city text, country_code text, website text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.stage = 'won' and l.contract_confirmed_at is not null, l.company_name, l.city, l.country_code, l.website
  from public.leads l
  where l.id = target_lead
    and (private.is_delivery_manager() or private.is_trusted_session());
$$;

-- ---------------------------------------------------------------------------------------------------
-- Guards and triggers
-- ---------------------------------------------------------------------------------------------------

create function private.guard_client_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  trusted constant boolean := private.is_trusted_session();
  source record;
begin
  new.created_at := now();
  new.updated_at := now();
  new.archived_at := null;
  new.archived_by := null;

  if not trusted then
    if not private.is_delivery_manager() then
      raise exception 'Only administrators can create clients' using errcode = '42501';
    end if;
    new.created_by := (select auth.uid());
  end if;

  if new.source_lead_id is null then
    new.name := btrim(new.name);
    return new;
  end if;

  select * into source from private.lead_conversion_source(new.source_lead_id);
  if not found or not source.eligible then
    raise exception 'Only a won lead with a confirmed contract can become a client' using errcode = '23514';
  end if;

  -- A linked client takes its details from the lead. Values the caller sends must be absent or identical: they are
  -- never silently overwritten and never stored if they conflict.
  if (new.name is not null and btrim(new.name) is distinct from source.company_name)
     or (new.city is not null and new.city is distinct from source.city)
     or (new.country_code is not null and new.country_code is distinct from source.country_code)
     or (new.website is not null and new.website is distinct from source.website) then
    raise exception 'A client created from a lead takes its details from the lead' using errcode = '23514';
  end if;

  new.name := source.company_name;
  new.city := source.city;
  new.country_code := source.country_code;
  new.website := source.website;
  return new;
end;
$$;

create trigger clients_guard_insert
  before insert on public.clients
  for each row execute function private.guard_client_insert();

-- Fires only for rows actually inserted (a row skipped by ON CONFLICT DO NOTHING fires nothing).
create function private.record_client_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
begin
  if new.source_lead_id is null then
    insert into public.client_private (client_id, updated_by) values (new.id, actor);
    return new;
  end if;

  insert into public.client_private (client_id, contact_name, email, phone, updated_by)
  select new.id, l.contact_name, l.email, l.phone, actor
  from public.leads l
  where l.id = new.source_lead_id;

  insert into public.lead_activities (lead_id, actor_id, kind, details)
  values (new.source_lead_id, actor, 'converted_to_client', jsonb_build_object('client_id', new.id));
  return new;
end;
$$;

create trigger clients_record_created
  after insert on public.clients
  for each row execute function private.record_client_created();

create function private.guard_client_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if new.id is distinct from old.id
     or new.source_lead_id is distinct from old.source_lead_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'This client field cannot be changed' using errcode = '42501';
  end if;

  -- An archived client is read-only; the only allowed change is restoring it.
  if old.archived_at is not null and new.archived_at is not null
     and (new.name, new.city, new.country_code, new.website, new.status)
         is distinct from (old.name, old.city, old.country_code, old.website, old.status) then
    raise exception 'An archived client cannot be edited; restore it first' using errcode = '42501';
  end if;

  if (new.archived_at is null) <> (old.archived_at is null) then
    if new.archived_at is not null then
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

create trigger clients_guard_update
  before update on public.clients
  for each row execute function private.guard_client_update();

create function private.guard_client_private_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.client_id is distinct from old.client_id then
    raise exception 'This client field cannot be changed' using errcode = '42501';
  end if;
  new.email := nullif(lower(btrim(new.email)), '');
  new.updated_by := (select auth.uid());
  new.updated_at := now();
  return new;
end;
$$;

create trigger client_private_guard_update
  before update on public.client_private
  for each row execute function private.guard_client_private_update();

create trigger clients_prevent_truncate
  before truncate on public.clients
  for each statement execute function private.prevent_truncate();

create trigger client_private_prevent_truncate
  before truncate on public.client_private
  for each statement execute function private.prevent_truncate();

-- ---------------------------------------------------------------------------------------------------
-- Conversion RPC (SECURITY INVOKER: RLS, grants and the triggers above apply)
-- ---------------------------------------------------------------------------------------------------

-- Returns the client for the lead and whether this call created it. A repeated or concurrent call returns the existing
-- client with created = false; a concurrent winner's row is read in a new statement, after it committed.
create function public.convert_lead_to_client(lead uuid)
returns table (client_id uuid, created boolean)
language plpgsql
set search_path = ''
as $$
declare
  new_id uuid;
begin
  insert into public.clients (source_lead_id)
  values (lead)
  on conflict (source_lead_id) do nothing
  returning id into new_id;

  if new_id is not null then
    return query select new_id, true;
    return;
  end if;

  return query select c.id, false from public.clients c where c.source_lead_id = lead;
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------------------------------

revoke execute on function
  private.is_delivery_manager(),
  private.lead_conversion_source(uuid),
  private.guard_client_insert(),
  private.record_client_created(),
  private.guard_client_update(),
  private.guard_client_private_update(),
  public.convert_lead_to_client(uuid)
from public, anon, authenticated, service_role;

-- Called by policies and invoker triggers evaluated as the requesting user.
grant execute on function private.is_delivery_manager(), private.lead_conversion_source(uuid) to authenticated;
grant execute on function public.convert_lead_to_client(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Table privileges and policies
-- ---------------------------------------------------------------------------------------------------

grant select on table public.clients to authenticated, service_role;
grant insert (name, city, country_code, website, source_lead_id, status) on table public.clients to authenticated;
grant update (name, city, country_code, website, status, archived_at) on table public.clients to authenticated;

-- No INSERT or DELETE for any API role: rows are created only by record_client_created.
grant select on table public.client_private to authenticated, service_role;
grant update (contact_name, email, phone, notes) on table public.client_private to authenticated;

create policy "clients_select_manager"
  on public.clients for select to authenticated
  using ((select private.is_delivery_manager()));

create policy "clients_insert_manager"
  on public.clients for insert to authenticated
  with check ((select private.is_delivery_manager()));

create policy "clients_update_manager"
  on public.clients for update to authenticated
  using ((select private.is_delivery_manager()))
  with check ((select private.is_delivery_manager()));

create policy "client_private_select_manager"
  on public.client_private for select to authenticated
  using ((select private.is_delivery_manager()));

create policy "client_private_update_manager"
  on public.client_private for update to authenticated
  using ((select private.is_delivery_manager()))
  with check ((select private.is_delivery_manager()));
