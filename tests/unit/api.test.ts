import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bundled from '@/data/resources.json';
import { GET as getPlaces, POST, PUT } from '@/app/api/resources/route';
import { GET as getReports, PATCH } from '@/app/api/reports/route';
import { toResourceRow } from '@/lib/rowMapping';
import { readJsonBody } from '@/lib/server/http';
import type { Resource } from '@/lib/types';

const fetch = vi.fn<typeof globalThis.fetch>();
const id = '8d37c49e-4a1e-41f9-8b9d-f07f97d5f088';
const report = {
  id, resource_id: 'center', kind: 'helpful', status: 'new', resources: { name: 'Center' },
  created_at: '2026-11-01T07:03:00Z', submitted_at: '2026-11-01T07:00:00Z',
};
const place: Resource = {
  id: 'center', name: 'Center', description: 'Eat lunch.', categories: ['food'], barriers: [],
  sourceUrl: 'https://example.org/', hours: { kind: 'always' }, published: true,
  lastVerified: '2026-12-01',
};
const row = toResourceRow(place);
const noStore = 'no-store';
const cacheable = 'public, s-maxage=60, stale-while-revalidate=600';

function req(path: string, method = 'GET', data?: unknown, passcode = 'eugene-demo') {
  return new Request(`https://example.org/api/${path}`, {
    method,
    headers: passcode ? { Authorization: `Bearer ${passcode}` } : {},
    body: typeof data === 'string' ? data : JSON.stringify(data),
  });
}

async function check(response: Response, status: number, expected: object, cache = noStore) {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe(cache);
  expect(await response.json()).toMatchObject(expected);
}

beforeEach(() => {
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    if (url.endsWith('/rpc/nse_admin_attempt')) return Promise.resolve(Response.json([{ retry_after: 0 }]));
    return fetch(url, init);
  });
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
  vi.stubEnv('SUPABASE_SECRET_KEY', '');
  vi.stubEnv('ADMIN_PASSCODE', '');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  fetch.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('protects every admin read and write before mode selection or body parsing', async () => {
  const requests = [
    getPlaces(req('resources?scope=all', 'GET', undefined, '')),
    getReports(req('reports', 'GET', undefined, 'wrong')),
    POST(req('resources', 'POST', '{', 'wrong')),
    PUT(req('resources', 'PUT', place, '')),
    PATCH(req('reports', 'PATCH', null, '')),
  ];
  for (const response of await Promise.all(requests)) {
    await check(response, 401, { error: 'unauthorized' });
  }
  vi.stubEnv('NODE_ENV', 'production');
  await check(await getReports(req('reports')), 503, { error: 'admin_disabled' });
  expect(fetch).not.toHaveBeenCalled();
});

it('serves bundled data in local mode and rejects authenticated writes', async () => {
  await check(await getPlaces(req('resources', 'GET', undefined, '')), 200, {
    source: 'bundled',
    generatedAt: expect.any(String),
    resources: bundled.resources.filter((item) => item.published),
  }, cacheable);
  await check(await getPlaces(req('resources?scope=all')), 200, { mode: 'local', resources: bundled.resources });
  await check(await getReports(req('reports')), 200, { mode: 'local', reports: [] });
  for (const response of await Promise.all([
    POST(req('resources', 'POST', place)),
    PUT(req('resources', 'PUT', place)),
    PATCH(req('reports', 'PATCH', { id, status: 'resolved' })),
  ])) await check(response, 409, { error: 'local_mode' });
  expect(fetch).not.toHaveBeenCalled();
});

it('handles UTF-8 split across chunks and limits the actual stream even with a short header', async () => {
  const makeRequest = () => {
    const bytes = new TextEncoder().encode('"好"');
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, 2));
        controller.enqueue(bytes.slice(2));
        controller.close();
      },
    });
    return new Request('https://example.org/', {
      method: 'POST', body, duplex: 'half', headers: { 'Content-Length': '1' },
    } as RequestInit);
  };
  expect(await readJsonBody(makeRequest(), 5)).toEqual({ ok: true, value: '好' });
  expect(await readJsonBody(makeRequest(), 4)).toMatchObject({ ok: false, status: 413 });
});

describe('cloud routes', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://data.example.org/');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-public');
    vi.stubEnv('SUPABASE_SECRET_KEY', 'test-private');
  });

  it('requires the private key only for admin reads and writes', async () => {
    vi.stubEnv('SUPABASE_SECRET_KEY', '');
    const missing = { error: 'missing_config', missing: 'SUPABASE_SECRET_KEY' };
    await check(await getReports(req('reports')), 503, missing);
    await check(await getPlaces(req('resources?scope=all')), 503, missing);
    await check(await POST(req('resources', 'POST', place)), 503, missing);
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(Response.json([row, { ...row, published: false }, { id: 'bad' }]));
    await check(await getPlaces(req('resources', 'GET', undefined, '')), 200, {
      source: 'supabase', resources: [place],
    }, cacheable);
    const [url, init] = fetch.mock.calls[0];
    expect(String(url)).toContain('published=eq.true');
    const headers = new Headers(init?.headers);
    expect(headers.get('apikey')).toBe('test-public');
    expect(headers.has('Authorization')).toBe(false);
    expect(console.warn).toHaveBeenCalled();
  });

  it('returns all valid places and reports damaged rows, including across page limits', async () => {
    fetch.mockResolvedValueOnce(Response.json([row], { headers: { 'Content-Range': '0-0/3' } }));
    fetch.mockResolvedValueOnce(Response.json([{ ...row, id: 'off', published: false }, { id: 'bad' }]));
    await check(await getPlaces(req('resources?scope=all')), 200, {
      mode: 'supabase', resources: [place, { ...place, id: 'off', published: false }],
      invalid: [{ index: 2, id: 'bad' }],
    });
    expect(fetch.mock.calls[1][0]).toContain('offset=1');
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('apikey')).toBe('test-private');
  });

  it('returns field errors for invalid writes and rejects oversized input before forwarding', async () => {
    await check(await POST(req('resources', 'POST', '{')), 400, { error: 'invalid_json', issues: [{ path: 'body' }] });
    await check(await PUT(req('resources', 'PUT', { ...place, name: '' })), 400, {
      error: 'invalid_body', issues: [{ path: 'name' }],
    });
    await check(await PATCH(req('reports', 'PATCH', { id, status: 'bad' })), 400, {
      error: 'invalid_body', issues: [{ path: 'status' }],
    });
    await check(await getReports(req('reports?status=bad')), 400, { issues: [{ path: 'status' }] });
    await check(await POST(req('resources', 'POST', '好'.repeat(11000))), 413, { error: 'body_too_large' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('inserts and updates mapped rows using only the secret key', async () => {
    fetch.mockResolvedValueOnce(Response.json([row], { status: 201 }));
    fetch.mockResolvedValueOnce(Response.json([row]));
    await check(await POST(req('resources', 'POST', place)), 201, { resource: place });
    await check(await PUT(req('resources', 'PUT', place)), 200, { resource: place });
    const [[, insert], [url, update]] = fetch.mock.calls;
    expect(insert?.method).toBe('POST');
    expect(JSON.parse(String(insert?.body))).toEqual(row);
    expect(new Headers(insert?.headers).get('apikey')).toBe('test-private');
    expect(new Headers(insert?.headers).has('Authorization')).toBe(false);
    expect(url).toContain('id=eq.center');
    expect(update?.method).toBe('PATCH');
    expect(JSON.parse(String(update?.body))).not.toHaveProperty('id');
  });

  it('distinguishes duplicate IDs and missing records', async () => {
    fetch.mockResolvedValueOnce(Response.json({ code: '23505' }, { status: 409 }));
    fetch.mockResolvedValueOnce(Response.json([]));
    await check(await POST(req('resources', 'POST', place)), 409, { error: 'id_taken' });
    await check(await PUT(req('resources', 'PUT', place)), 404, { error: 'not_found' });
  });

  it('reads up to 100 reports in server creation order with embedded names', async () => {
    fetch.mockResolvedValueOnce(Response.json(Array(101).fill(report)));
    const response = await getReports(req('reports?status=new'));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe(noStore);
    const data = await response.json();
    expect(data.mode).toBe('supabase');
    expect(data.total).toBe(101);
    expect(data.reports).toHaveLength(100);
    expect(data.reports[0]).toMatchObject({ id, resourceName: 'Center', createdAt: report.submitted_at });
    const url = new URL(String(fetch.mock.calls[0][0]));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      select: '*,resources(name)', status: 'eq.new', order: 'created_at.desc,id.desc', limit: '100', offset: '0',
    });
  });

  it('counts the status filter and reads past 100 even with a smaller upstream cap', async () => {
    for (const bad of ['1.5', '-1', '1e2', '1x', '1000000000']) {
      await check(await getReports(req('reports?offset=' + bad)), 400, { issues: [{ path: 'offset' }] });
    }
    fetch.mockResolvedValueOnce(Response.json([report], { headers: { 'Content-Range': '100-100/102' } }));
    fetch.mockResolvedValueOnce(Response.json([report], { headers: { 'Content-Range': '101-101/102' } }));
    await check(await getReports(req('reports?offset=100')), 200, { total: 102, reports: [{ id }, { id }] });
    expect(fetch.mock.calls[0][0]).toContain('limit=100&offset=100');
    expect(fetch.mock.calls[1][0]).toContain('limit=99&offset=101');
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('Prefer')).toBe('count=exact');
  });

  it('returns an updated total when the last page was cleared by another moderator', async () => {
    fetch.mockResolvedValueOnce(Response.json({ code: 'PGRST103' }, {
      status: 416, headers: { 'Content-Range': '*/98' },
    }));
    await check(await getReports(req('reports?offset=100')), 200, { total: 98, reports: [] });
  });

  it.each(['new', 'resolved', 'dismissed'])('updates a report to %s and sets resolved_at', async (status) => {
    fetch.mockResolvedValueOnce(Response.json([{ ...report, status }]));
    await check(await PATCH(req('reports', 'PATCH', { id, status })), 200, { report: { id, status } });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toContain(`id=eq.${id}`);
    expect(init?.method).toBe('PATCH');
    expect(JSON.parse(String(init?.body))).toEqual({
      status, resolved_at: status === 'new' ? null : expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    });
  });

  it('never returns or logs keys, upstream bodies or request details', async () => {
    fetch.mockResolvedValueOnce(Response.json({
      code: 'PGRST123', message: 'test-private', details: 'sensitive',
    }, { status: 403 }));
    fetch.mockRejectedValueOnce(new Error('test-private'));
    for (const response of [await getReports(req('reports')), await getPlaces(req('resources?scope=all'))]) {
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: 'upstream_error' });
    }
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toMatch(/test-private|sensitive|eugene-demo/);
  });
});
