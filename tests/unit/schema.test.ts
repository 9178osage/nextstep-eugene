import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { RESOURCE_COLUMNS } from '@/lib/rowMapping';

const sql = readFileSync('supabase/schema.sql', 'utf8').toLowerCase();

function columns(table: string) {
  const definition = sql.split(`create table if not exists public.${table} (`)[1].split('\n);')[0];
  return [...definition.matchAll(/^  (\w+) (?!constraint\b)(?:text|uuid|jsonb|timestamptz|date|boolean)\b/gm)]
    .map((match) => match[1]).sort();
}

it('matches the resource row mapping and the exact set of non-identifying report fields', () => {
  expect(columns('resources')).toEqual([...RESOURCE_COLUMNS, 'created_at', 'updated_at'].sort());
  expect(columns('reports')).toEqual([
    'id', 'resource_id', 'kind', 'note', 'place_name', 'place_category', 'place_address',
    'place_details', 'place_hours', 'status', 'submitted_at', 'created_at', 'resolved_at',
  ].sort());
});

it('enables RLS and restricts the browser to published places and new report submissions', () => {
  for (const table of ['resources', 'reports']) {
    expect(sql).toContain(`alter table public.${table} enable row level security`);
    expect(sql).toContain(`revoke all on public.${table} from public, anon, authenticated`);
  }
  expect(sql).toContain('for select to anon, authenticated using (published = true)');
  expect(sql).toContain("for insert to anon, authenticated with check (status = 'new' and resolved_at is null)");
  const insert = sql.match(/grant insert \(([^)]+)\) on public.reports to anon, authenticated/);
  expect(insert?.[1].split(',').map((field) => field.trim()).sort()).toEqual(
    columns('reports').filter((name) => !['created_at', 'resolved_at', 'status'].includes(name)),
  );
});
