import 'server-only';
import { LIMITS } from '../config';
import type { Result } from '../types';
import { checkAdmin } from './adminAuth';
import {
  ConflictError,
  getServerSupabase,
  MissingSecretError,
  NotFoundError,
  UpstreamError,
} from './supabaseAdmin';

const tooLarge = { ok: false, status: 413, error: 'body_too_large' } as const;
const invalidJson = { ok: false, status: 400, error: 'invalid_json' } as const;

export function parseBodyText(text: string, maxBytes: number):
  | { ok: true; value: unknown }
  | { ok: false; status: 400 | 413; error: 'invalid_json' | 'body_too_large' } {
  if (Buffer.byteLength(text, 'utf8') > maxBytes) return tooLarge;
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return invalidJson;
  }
}

/** Enforce the byte limit even for chunked requests with no Content-Length. */
export async function readJsonBody(
  request: Request,
  maxBytes: number = LIMITS.bodyBytes,
): Promise<ReturnType<typeof parseBodyText>> {
  if (Number(request.headers.get('content-length')) > maxBytes) return tooLarge;
  if (!request.body || request.bodyUsed) return invalidJson;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        void reader.cancel().catch(() => undefined);
        return tooLarge;
      }
      chunks.push(value);
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    return parseBodyText(text, maxBytes);
  } catch {
    return invalidJson;
  } finally {
    reader.releaseLock();
  }
}

export function jsonResponse(
  data: unknown,
  init: { status?: number; cache: 'public' | 'no-store' },
): Response {
  const cache = init.cache === 'public' ? 'public, s-maxage=60, stale-while-revalidate=600' : 'no-store';
  return Response.json(data, { status: init.status ?? 200, headers: { 'Cache-Control': cache } });
}

export function adminResponse(data: unknown, status = 200): Response {
  return jsonResponse(data, { status, cache: 'no-store' });
}

export function denyUnauthorized(request: Request): Response | null {
  const guard = checkAdmin(request);
  return guard.ok ? null : adminResponse({ error: guard.error }, guard.status);
}

export function apiError(error: unknown): Response {
  if (error instanceof MissingSecretError) {
    return adminResponse({ error: 'missing_config', missing: 'SUPABASE_SECRET_KEY' }, 503);
  }
  if (error instanceof ConflictError) {
    return adminResponse({
      error: 'id_taken',
      issues: [{ path: 'id', message: 'This ID is in use. Reload and try again.' }],
    }, 409);
  }
  if (error instanceof NotFoundError) return adminResponse({ error: 'not_found' }, 404);
  if (error instanceof UpstreamError) console.warn('Upstream response', error.status, error.code);
  return adminResponse({ error: 'upstream_error' }, 502);
}

/** All writes require the same guard, mode, size and JSON checks before touching Supabase. */
export async function adminWrite<T>(
  request: Request,
  validate: (value: unknown) => Result<T>,
  save: (value: T) => Promise<Response>,
): Promise<Response> {
  const denied = denyUnauthorized(request);
  if (denied) return denied;
  if (!getServerSupabase()) return adminResponse({ error: 'local_mode' }, 409);
  const body = await readJsonBody(request);
  if (!body.ok) {
    const issues = [{ path: 'body', message: body.status === 413 ? 'Use up to 32 KB.' : 'Send valid JSON.' }];
    return adminResponse({ error: body.error, issues }, body.status);
  }
  const result = validate(body.value);
  if (!result.ok) return adminResponse({ error: 'invalid_body', issues: result.issues }, 400);
  try {
    return await save(result.value);
  } catch (error) {
    return apiError(error);
  }
}
