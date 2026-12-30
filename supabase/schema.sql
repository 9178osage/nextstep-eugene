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

create index if not exists reports_status_created_idx on public.reports (status, created_at desc);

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
