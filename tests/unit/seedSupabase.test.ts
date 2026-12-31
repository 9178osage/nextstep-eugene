import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { seedSupabase } from '../../scripts/seed-supabase';

vi.mock('node:fs/promises', () => {
  const readFile = vi.fn();
  return { readFile, default: { readFile } };
});

const fetch = vi.fn<typeof globalThis.fetch>();
const env: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  NEXT_PUBLIC_SUPABASE_URL: 'https://example.org/',
  SUPABASE_SECRET_KEY: 'test-only-key',
};
const place = {
  id: 'center', name: 'Center', description: 'Eat lunch.', categories: ['food'], barriers: [],
  sourceUrl: 'https://example.org/', hours: { kind: 'always' }, published: true,
  lastVerified: '2026-12-01', updatedAt: '2026-12-01T12:00:00Z',
};

beforeEach(() => {
  vi.stubGlobal('fetch', fetch);
  vi.mocked(readFile).mockResolvedValue(JSON.stringify({ resources: [place] }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('upserts all rows by ID with a secret key and no bearer token', async () => {
  vi.mocked(readFile).mockResolvedValue(JSON.stringify({
    resources: [{ ...place, name: ' Center ', description: '  Eat lunch. ' }, { ...place, id: 'other', published: false }],
  }));
  fetch.mockResolvedValue(new Response(null, { status: 201 }));
  expect(await seedSupabase(env)).toBe(2);
  expect(readFile).toHaveBeenCalledWith('src/data/resources.json', 'utf8');
  const [url, init] = fetch.mock.calls[0];
  expect(url).toBe('https://example.org/rest/v1/resources?on_conflict=id');
  expect(init?.method).toBe('POST');
  const headers = new Headers(init?.headers);
  expect(headers.get('apikey')).toBe(env.SUPABASE_SECRET_KEY);
  expect(headers.has('Authorization')).toBe(false);
  expect(headers.get('Prefer')).toBe('resolution=merge-duplicates,return=minimal');
  const rows = JSON.parse(String(init?.body));
  expect(rows).toMatchObject([
    { id: 'center', name: 'Center', description: 'Eat lunch.', last_verified: '2026-12-01', phone: null },
    { id: 'other', published: false },
  ]);
  expect(rows[0]).not.toHaveProperty('updated_at');
});

it('stops before sending if configuration or any record is invalid', async () => {
  await expect(seedSupabase({ ...env, NEXT_PUBLIC_SUPABASE_URL: 'http://example.org' })).rejects.toThrow('HTTPS');
  await expect(seedSupabase({ ...env, NEXT_PUBLIC_SUPABASE_URL: '' })).rejects.toThrow('NEXT_PUBLIC_SUPABASE_URL');
  await expect(seedSupabase({ ...env, SUPABASE_SECRET_KEY: '' })).rejects.toThrow('SUPABASE_SECRET_KEY');
  vi.mocked(readFile).mockResolvedValue(JSON.stringify({ resources: [place, null] }));
  await expect(seedSupabase(env)).rejects.toThrow('invalid places');
  expect(fetch).not.toHaveBeenCalled();
});

it('reports a status without exposing private response data', async () => {
  fetch.mockResolvedValue(new Response('private details', { status: 403 }));
  await expect(seedSupabase(env)).rejects.toThrow('Supabase rejected the import (HTTP 403).');
});
