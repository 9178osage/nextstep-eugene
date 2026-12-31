-- Run on a disposable local stack after applying supabase/schema.sql twice.
-- The transaction leaves no test rows behind, even if a check fails.
begin;
insert into public.resources
  (id, name, categories, description, hours, source_url, last_verified, published, updated_at)
values
  ('nse-test-open', 'A', '{food}', 'A', '{"kind":"always"}', 'https://example.org', current_date, true, '2000-01-01'),
  ('nse-test-hidden', 'B', '{food}', 'B', '{"kind":"always"}', 'https://example.org', current_date, false, '2000-01-01');
update public.resources set name = 'Updated' where id = 'nse-test-open';
do $$
begin
  if not exists (select 1 from public.resources where id = 'nse-test-open' and updated_at > '2000-01-01') then
    raise exception 'updated_at trigger did not run';
  end if;
  begin
    update public.resources set website = 'javascript:invalid' where id = 'nse-test-open';
    raise exception 'Invalid website accepted';
  exception when check_violation then null;
  end;
  begin
    update public.resources set source_url = 'file:///invalid' where id = 'nse-test-open';
    raise exception 'Invalid source URL accepted';
  exception when check_violation then null;
  end;
end $$;

update nse_private.limits set failures = 0, until_at = '-infinity';
set local role anon;
do $$
begin
  begin
    perform * from public.nse_admin_attempt(false);
    raise exception 'Anonymous admin counter reset succeeded';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.resources where id in ('nse-test-open','nse-test-hidden')) <> 1
     or not exists (select 1 from public.resources where id = 'nse-test-open') then
    raise exception 'Public visibility policy failed';
  end if;
  begin
    update public.resources set name = 'Changed' where id = 'nse-test-open';
    raise exception 'Anonymous resource update succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.reports;
    raise exception 'Anonymous report read succeeded';
  exception when insufficient_privilege then null;
  end;
  insert into public.reports(id, resource_id, kind, note)
    values ('e2fe7ed7-7c8d-485c-bc9e-26476b37a700','nse-test-open','helpful','Test');
  insert into public.reports(id, resource_id, kind, note) values
    ('e2fe7ed7-7c8d-485c-bc9e-26476b37a705','nse-test-hidden','other','Keep note'),
    ('e2fe7ed7-7c8d-485c-bc9e-26476b37a706','nse-test-absent','other','Keep note');
  begin
    insert into public.reports(id, kind, status)
      values ('e2fe7ed7-7c8d-485c-bc9e-26476b37a701','other','resolved');
    raise exception 'Anonymous status override succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.reports(id, kind, resolved_at)
      values ('e2fe7ed7-7c8d-485c-bc9e-26476b37a702','other',now());
    raise exception 'Anonymous timestamp override succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.reports(id, kind, place_name)
      values ('e2fe7ed7-7c8d-485c-bc9e-26476b37a703','new_place','  ');
    raise exception 'Blank place name accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.reports(id, kind, note)
      values ('e2fe7ed7-7c8d-485c-bc9e-26476b37a704','other',repeat('x',501));
    raise exception 'Long note accepted';
  exception when check_violation then null;
  end;
end $$;
reset role;
do $$
begin
  if (select count(*) from public.reports where id in (
    'e2fe7ed7-7c8d-485c-bc9e-26476b37a705','e2fe7ed7-7c8d-485c-bc9e-26476b37a706'
  ) and resource_id is null and note = 'Keep note') <> 2 then
    raise exception 'Unavailable report targets were not handled consistently';
  end if;
  if not exists (
    select 1 from public.reports where id = 'e2fe7ed7-7c8d-485c-bc9e-26476b37a700'
      and status = 'new' and resolved_at is null and resource_id = 'nse-test-open'
  ) then
    raise exception 'Anonymous report not saved with expected defaults';
  end if;
end $$;

set local role authenticated;
insert into public.reports(id, kind) select gen_random_uuid(), 'helpful' from generate_series(1,57);
set local role anon;
do $$
begin
  begin
    insert into public.reports(id, kind) values (gen_random_uuid(), 'other');
    raise exception 'Exceeded shared report burst';
  exception when sqlstate 'PT429' then null;
  end;
end $$;
reset role;
update nse_private.limits set until_at = until_at - interval '1 minute' where bucket = 'reports';
set local role anon;
insert into public.reports(id, kind) values (gen_random_uuid(), 'other');
reset role;
set local role service_role;
do $$
begin
  for i in 1..5 loop
    if (select retry_after from public.nse_admin_attempt(true)) <> 0 then
      raise exception 'Admin throttled too early';
    end if;
  end loop;
  if (select retry_after from public.nse_admin_attempt(false)) not between 1 and 30 then
    raise exception 'Admin cooldown missing';
  end if;
end $$;
reset role;
update nse_private.limits set until_at = now() - interval '1 minute' where bucket = 'admin';
do $$
begin
  if (select retry_after from public.nse_admin_attempt(false)) <> 0 then
    raise exception 'Admin cooldown failed to expire';
  end if;
end $$;
rollback;
