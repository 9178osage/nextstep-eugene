import { afterEach, expect, it, vi } from 'vitest';
import {
  AdminError,
  createResource,
  listAllResources,
  listReports,
  listResourcesWithIssues,
  updateReport,
  updateResource,
  verifyPasscode,
} from '@/lib/adminClient';
import type { Resource } from '@/lib/types';

afterEach(() => { vi.unstubAllGlobals(); });

const place: Resource = {
  id: 'park', name: 'Park', categories: ['food'], description: 'Get lunch.',
  hours: { kind: 'always' }, barriers: [], sourceUrl: 'https://example.org/',
  lastVerified: '2026-01-10', published: true,
};

it('uses private same-origin requests and unwraps admin responses', async () => {
  const auth = 'test-only';
  const report = { id: '123', status: 'resolved' };
  const invalid = [{ index: 2, issues: [{ path: 'id', message: 'Missing ID.' }] }];
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  for (const body of [
    { mode: 'supabase', reports: [] }, { resources: [place], invalid }, { resources: [place] },
    { resource: place }, { resource: place }, { reports: [report] }, { report },
  ]) fetch.mockResolvedValueOnce(Response.json(body));
  expect(await verifyPasscode(auth)).toEqual({ mode: 'supabase' });
  expect(await listResourcesWithIssues(auth)).toEqual({ resources: [place], invalid });
  expect(await listAllResources(auth)).toEqual([place]);
  expect(await createResource(auth, place)).toEqual(place);
  expect(await updateResource(auth, place)).toEqual(place);
  expect(await listReports(auth, 'resolved')).toEqual([report]);
  expect(await updateReport(auth, '123', 'resolved')).toEqual(report);
  expect(fetch.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
    ['/api/reports', 'GET'], ['/api/resources?scope=all', 'GET'], ['/api/resources?scope=all', 'GET'],
    ['/api/resources', 'POST'], ['/api/resources', 'PUT'], ['/api/reports?status=resolved', 'GET'],
    ['/api/reports', 'PATCH'],
  ]);
  for (const [, init] of fetch.mock.calls) {
    expect(new Headers(init?.headers).get('Authorization')).toBe(`Bearer ${auth}`);
    expect(init?.cache).toBe('no-store');
  }
  expect(fetch.mock.calls[6][1]?.body).toBe(JSON.stringify(report));
});

it.each([
  [401, 'unauthorized', 'unauthorized'], [503, 'admin_disabled', 'disabled'],
  [503, 'missing_config', 'missing_config'], [409, 'local_mode', 'local_mode'],
  [400, 'invalid_body', 'invalid'], [409, 'id_taken', 'id_taken'], [429, 'rate_limited', 'rate_limited'],
  [413, 'body_too_large', 'invalid'], [502, 'upstream_error', 'upstream'],
] as const)('maps %i %s to %s', async (status, error, kind) => {
  const issues = [{ path: 'id', message: 'Try again.' }];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error, issues }, { status })));
  await expect(verifyPasscode('test-only')).rejects.toMatchObject({ kind, issues });
});

it('hides the original network failure', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('private')));
  const result = verifyPasscode('test-only');
  await expect(result).rejects.toBeInstanceOf(AdminError);
  await expect(result).rejects.toMatchObject({ kind: 'network', message: 'network' });
});
