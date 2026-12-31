import 'server-only';
import { REPORT_PAGE_SIZE, resolveSupabasePublic } from '../config';
import type { ResourceRow } from '../rowMapping';
import { restRequest } from '../supabaseRest';
import type { ReportStatus } from '../types';

export function getServerSupabase(env: NodeJS.ProcessEnv = process.env) {
  const config = resolveSupabasePublic(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (!config) return null;
  return {
    url: config.url,
    publicKey: config.key,
    secretKey: env.SUPABASE_SECRET_KEY?.trim() || null,
  };
}

export class MissingSecretError extends Error {}
export class ConflictError extends Error {}
export class NotFoundError extends Error {}
export class UpstreamError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super('Upstream request failed');
  }
}

/** PostgREST errors can contain row contents. Keep only recognizable error codes. */
function errorCode(value: unknown): string | undefined {
  if (value && typeof value === 'object' && 'code' in value && typeof value.code === 'string') {
    if (/^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(value.code)) return value.code;
  }
}

async function query(path: string, admin: boolean, init: RequestInit = {}) {
  const config = getServerSupabase();
  if (!config) throw new UpstreamError(0);
  const key = admin ? config.secretKey : config.publicKey;
  if (!key) throw new MissingSecretError();

  // Do not follow a redirect with our API key or cache a private response.
  const response = await restRequest(config.url, key, `/rest/v1/${path}`, {
    ...init,
    cache: 'no-store',
    redirect: 'error',
  }).catch(() => { throw new UpstreamError(0); });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = errorCode(body);
    // Another moderator may empty the last page between clicks.
    const range = response.headers.get('content-range');
    if (response.status === 416 && code === 'PGRST103' && path.startsWith('reports?') &&
        range && /^\*\/\d+$/.test(range)) {
      return { rows: [], range };
    }
    if (response.status === 409 && code === '23505') throw new ConflictError();
    throw new UpstreamError(response.status, code);
  }
  if (!Array.isArray(body)) throw new UpstreamError(response.status);
  return { rows: body as unknown[], range: response.headers.get('content-range') };
}

/** Only the outcome reaches the shared counter. Never forward an admin credential. */
export async function recordAdminAttempt(failed: boolean): Promise<number> {
  const { rows } = await query('rpc/nse_admin_attempt', true, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ failed }),
  });
  const wait = (rows[0] as { retry_after?: number } | undefined)?.retry_after;
  if (typeof wait !== 'number' || !Number.isInteger(wait) || wait < 0 || wait > 30) {
    throw new UpstreamError(0);
  }
  return wait;
}

export async function selectResources(opts: { includeUnpublished: boolean }): Promise<unknown[]> {
  const all = opts.includeUnpublished;
  const path = `resources?select=*&order=id.asc${all ? '' : '&published=eq.true'}`;
  const resources: unknown[] = [];
  // Supabase caps the number of rows per response. Use its total, not a guessed page size.
  for (;;) {
    const offset = resources.length;
    const { rows, range } = await query(offset ? `${path}&offset=${offset}` : path, all, {
      headers: { Prefer: 'count=exact' },
    });
    if (!rows.length) break;
    resources.push(...rows);
    const total = Number(range?.split('/')[1]);
    if (!Number.isFinite(total) || resources.length >= total) break;
  }
  return resources;
}

async function writeRow(path: string, method: 'POST' | 'PATCH', data: unknown): Promise<unknown> {
  const { rows } = await query(path, true, {
    method,
    headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify(data),
  });
  if (!rows.length && method === 'PATCH') throw new NotFoundError();
  if (rows.length !== 1) throw new UpstreamError(0);
  return rows[0];
}

export function insertResource(row: ResourceRow): Promise<unknown> {
  return writeRow('resources', 'POST', row);
}

export function updateResourceRow(row: ResourceRow): Promise<unknown> {
  const { id, ...changes } = row;
  return writeRow(`resources?id=eq.${encodeURIComponent(id)}`, 'PATCH', changes);
}

export async function selectReports(status: ReportStatus, offset: number) {
  const path = `reports?select=*,resources(name)&status=eq.${status}&order=created_at.desc,id.desc`;
  const rows: unknown[] = [];
  // A project can have a lower PostgREST row cap than our page size.
  for (;;) {
    const start = offset + rows.length;
    const page = await query(`${path}&limit=${REPORT_PAGE_SIZE - rows.length}&offset=${start}`, true, {
      headers: { Prefer: 'count=exact' },
    });
    rows.push(...page.rows.slice(0, REPORT_PAGE_SIZE - rows.length));
    const count = Number(page.range?.split('/')[1]);
    const total = Number.isSafeInteger(count) && count >= 0 ? count : start + page.rows.length;
    if (!page.rows.length || rows.length >= REPORT_PAGE_SIZE || offset + rows.length >= total) {
      return { rows, total };
    }
  }
}

export function updateReportRow(id: string, status: ReportStatus): Promise<unknown> {
  return writeRow(`reports?id=eq.${encodeURIComponent(id)}&select=*,resources(name)`, 'PATCH', {
    status,
    resolved_at: status === 'new' ? null : new Date().toISOString(),
  });
}
