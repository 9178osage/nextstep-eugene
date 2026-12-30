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
end $$;

set local role anon;
do $$
begin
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
  if not exists (
    select 1 from public.reports where id = 'e2fe7ed7-7c8d-485c-bc9e-26476b37a700'
      and status = 'new' and resolved_at is null
  ) then
    raise exception 'Anonymous report not saved with expected defaults';
  end if;
end $$;
rollback;
