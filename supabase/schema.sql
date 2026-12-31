-- Run with the Supabase SQL editor as the database owner.
begin;

create table if not exists public.resources (
  id text primary key check (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(id) <= 64),
  name text not null check (char_length(name) between 1 and 120),
  categories text[] not null check (cardinality(categories) >= 1 and categories <@ array[
    'shelter', 'food', 'hygiene', 'health', 'day_center', 'id_documents', 'transit', 'jobs'
  ]::text[]),
  description text not null check (char_length(description) between 1 and 300),
  address text check (char_length(address) <= 200),
  phone text check (phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  website text check (char_length(website) <= 300),
  hours jsonb not null,
  barriers text[] not null default '{}' check (barriers <@ array[
    'no_id_needed', 'walk_in', 'free', 'pets_ok', 'families_welcome', 'wheelchair_access',
    'spanish_spoken', 'id_required', 'appointment_needed', 'small_fee', 'adults_only',
    'youth_only', 'sober_space', 'waitlist'
  ]::text[]),
  eligibility_note text check (char_length(eligibility_note) <= 300),
  transit jsonb,
  source_url text not null check (char_length(source_url) between 1 and 300),
  last_verified date not null,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key,
  resource_id text references public.resources(id) on delete set null,
  kind text not null check (kind in (
    'hours_wrong', 'phone_wrong', 'closed_for_good', 'helpful', 'other', 'new_place'
  )),
  note text check (char_length(note) <= 500),
  place_name text check (char_length(place_name) <= 120),
  place_category text check (place_category in (
    'shelter', 'food', 'hygiene', 'health', 'day_center', 'id_documents', 'transit', 'jobs'
  )),
  place_address text check (char_length(place_address) <= 500),
  place_details text check (char_length(place_details) <= 500),
  place_hours text check (char_length(place_hours) <= 500),
  status text not null default 'new' check (status in ('new', 'resolved', 'dismissed')),
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  constraint new_place_has_name check (kind <> 'new_place' or coalesce(place_name, '') ~ '[^[:space:]]')
);

-- Apply the same protocol checks to upgrades and fresh installs. Never rewrite existing data.
alter table public.resources
  drop constraint if exists resources_web_protocol,
  drop constraint if exists resources_source_protocol;
alter table public.resources
  add constraint resources_web_protocol check (website ~* '^https?://[^[:space:]/?#]'),
  add constraint resources_source_protocol check (source_url ~* '^https?://[^[:space:]/?#]');

create index if not exists reports_status_created_idx on public.reports (status, created_at desc);

-- Two project-wide counters. No IP addresses, device IDs, passcodes or report contents.
create schema if not exists nse_private;
revoke all on schema nse_private from public, anon, authenticated;
create table if not exists nse_private.limits (
  bucket text primary key,
  failures integer not null default 0,
  until_at timestamptz not null default '-infinity'
);
revoke all on nse_private.limits from public, anon, authenticated;
insert into nse_private.limits (bucket) values ('admin'), ('reports') on conflict do nothing;

-- Serialize decisions for the single shared admin account across server instances.
create or replace function public.nse_admin_attempt(failed boolean)
  returns table (retry_after integer)
  language plpgsql security definer set search_path = '' as $$
declare
  counter nse_private.limits%rowtype;
  current_time_at timestamptz;
begin
  select * into strict counter from nse_private.limits where bucket = 'admin' for update;
  current_time_at := clock_timestamp();
  if counter.until_at <= current_time_at then
    counter.failures := 0;
  elsif counter.failures >= 5 then
    return query select ceil(extract(epoch from counter.until_at - current_time_at))::integer;
    return;
  end if;
  update nse_private.limits
     set failures = case when failed then counter.failures + 1 else 0 end,
         until_at = current_time_at + interval '30 seconds'
   where bucket = 'admin';
  return query select 0;
end;
$$;
revoke all on function public.nse_admin_attempt(boolean) from public, anon, authenticated;
grant execute on function public.nse_admin_attempt(boolean) to service_role;

-- Charge each row, including bulk inserts. Capacity 60 accommodates a full 50-item
-- offline queue. Refill one slot per minute. Rollback also refunds failed inserts.
create or replace function nse_private.accept_report() returns trigger
  language plpgsql security definer set search_path = '' as $$
declare
  arrival timestamptz := clock_timestamp();
begin
  update nse_private.limits
     set until_at = greatest(arrival, until_at) + interval '1 minute'
   where bucket = 'reports' and until_at <= arrival + interval '59 minutes';
  if not found then
    raise sqlstate 'PT429' using message = 'Please try again later.';
  end if;
  -- A place can disappear while a report is queued. Preserve the note and treat a
  -- missing and an unpublished target alike before the foreign key is checked.
  if new.resource_id is not null and not exists (
    select 1 from public.resources where id = new.resource_id and published
  ) then
    new.resource_id := null;
  end if;
  return new;
end;
$$;
revoke all on function nse_private.accept_report() from public, anon, authenticated;
drop trigger if exists reports_accept on public.reports;
create trigger reports_accept before insert on public.reports
  for each row execute function nse_private.accept_report();

create or replace function public.set_updated_at() returns trigger
  language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists resources_set_updated_at on public.resources;
create trigger resources_set_updated_at before update on public.resources
  for each row execute function public.set_updated_at();

alter table public.resources enable row level security;
alter table public.reports enable row level security;

-- The browser can read published places and submit reports without reading them back.
revoke all on public.resources from public, anon, authenticated;
revoke all on public.reports from public, anon, authenticated;
grant select on public.resources to anon, authenticated;
grant insert (
  id, resource_id, kind, note, place_name, place_category, place_address,
  place_details, place_hours, submitted_at
) on public.reports to anon, authenticated;

-- Work on projects without automatic grants to the service role as well.
grant select, insert, update on public.resources to service_role;
grant select, update on public.reports to service_role;

drop policy if exists "Public can read published resources" on public.resources;
create policy "Public can read published resources" on public.resources
  for select to anon, authenticated using (published = true);

drop policy if exists "Public can submit reports" on public.reports;
create policy "Public can submit reports" on public.reports
  for insert to anon, authenticated with check (status = 'new' and resolved_at is null);

commit;
