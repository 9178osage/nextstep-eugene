import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET as reports } from '@/app/api/reports/route';
import { GET as resources, POST as create } from '@/app/api/resources/route';
import { verifyPasscode } from '@/lib/adminClient';
import { resolveSupabasePublic, supabaseOrigin } from '@/lib/config';
import { checkAdmin, getAdminState } from '@/lib/server/adminAuth';
import { contentSecurityPolicy } from '@/lib/securityPolicy';

const code = '本机测试—宽字符🧭正确口令';
const request = (credential: string) => new Request('https://example.org/api/resources?scope=all', {
  headers: { Authorization: credential },
});

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
  vi.stubEnv('ADMIN_PASSCODE', code);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('requires 12 characters after trimming in production and rejects controls', () => {
  for (const pass of [' '.repeat(12), ' 12345678901 ', '🧭'.repeat(6), '123456789012\n']) {
    expect(getAdminState({ NODE_ENV: 'production', ADMIN_PASSCODE: pass }).state).toBe('disabled');
  }
  expect(getAdminState().state).toBe('enabled');
});

it('sends Unicode safely and compares the full credential without confusing encoded and raw input', async () => {
  const seen: string[] = [];
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const value = new Headers(init.headers).get('Authorization')!;
    seen.push(value);
    return checkAdmin(request(value)).ok
      ? Response.json({ mode: 'local' }) : Response.json({ error: 'unauthorized' }, { status: 401 });
  });
  await expect(verifyPasscode(code)).resolves.toEqual({ mode: 'local' });
  expect(seen[0]).toBe('NSE-UTF8 ' + Buffer.from(code).toString('base64'));
  for (const input of ['eugene’demo', 'invalid\r\nvalue', code + ' ', Buffer.from(code).toString('base64')]) {
    await expect(verifyPasscode(input)).rejects.toMatchObject({ kind: 'unauthorized' });
  }
});

it('shares the 30 second local cooldown across admin routes and never blocks public listings', async () => {
  vi.useFakeTimers();
  vi.stubEnv('ADMIN_PASSCODE', 'sample-admin-secret');
  const valid = request('Bearer sample-admin-secret');
  const invalid = request('Bearer incorrect');
  expect((await reports(valid)).status).toBe(200);
  for (const handler of [reports, resources, create, reports, resources]) {
    expect((await handler(invalid)).status).toBe(401);
  }
  const blocked = await reports(valid);
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get('cache-control')).toBe('no-store');
  expect(blocked.headers.get('retry-after')).toBe('30');
  expect((await resources(new Request('https://example.org/api/resources'))).status).toBe(200);
  vi.advanceTimersByTime(30_000);
  expect((await resources(valid)).status).toBe(200);
});

it('uses a server-only shared counter with no user data and fails closed on an invalid reply', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://data.example.org');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'example-public');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'example-secret');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fetch = vi.fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json([{ retry_after: 17 }]))
    .mockResolvedValueOnce(Response.json([]));
  vi.stubGlobal('fetch', fetch);
  const denied = await create(request('Bearer incorrect'));
  expect(denied.status).toBe(429);
  expect(denied.headers.get('retry-after')).toBe('17');
  expect((await reports(request('NSE-UTF8 ' + Buffer.from(code).toString('base64')))).status).toBe(502);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [index, [url, init]] of fetch.mock.calls.entries()) {
    expect(url).toBe('https://data.example.org/rest/v1/rpc/nse_admin_attempt');
    expect(new Headers(init?.headers).get('apikey')).toBe('example-secret');
    expect(JSON.parse(String(init?.body))).toEqual({ failed: index === 0 });
  }
});

it('accepts HTTPS origins only in production, permitting loopback HTTP for development', () => {
  for (const bad of ['http://localhost:54321', 'http://example.org', 'https://example.org/?id=3',
    'https://user@example.org', 'https://example.org/a', 'https://a:99999', 'https://*.example.org',
    'https://example.org;', 'data:text/plain,abc', 'invalid']) {
    expect(() => resolveSupabasePublic(bad, 'public')).toThrow('HTTPS');
  }
  expect(supabaseOrigin('  https://EXAMPLE.org/// ')).toBe('https://example.org');
  expect(supabaseOrigin('http://127.0.0.1:54321', false)).toBe('http://127.0.0.1:54321');
  expect(() => supabaseOrigin('http://example.org', false)).toThrow('HTTPS');
});

it('limits cloud connections to the configured project origin', async () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://data.example.org/');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'example-public');
  vi.resetModules();
  const policy = await import('@/lib/securityPolicy');
  expect(policy.contentSecurityPolicy()).toContain("connect-src 'self' https://data.example.org;");
  expect(contentSecurityPolicy({ nonce: 'test', preferencesHash: 'test' }))
    .toContain("script-src 'self' 'nonce-test' 'sha256-test';");
});
