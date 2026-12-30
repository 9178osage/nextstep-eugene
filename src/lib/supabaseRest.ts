import { NETWORK_TIMEOUT_MS } from './config';

/** A publishable or secret key is not a JWT. PostgREST accepts a bearer only for legacy keys. */
export function restHeaders(key: string, extra?: HeadersInit): Headers {
  const headers = new Headers(extra);
  headers.set('apikey', key);
  if (key.startsWith('eyJ')) headers.set('Authorization', `Bearer ${key}`);
  else headers.delete('Authorization');
  return headers;
}

export async function restRequest(
  baseUrl: string,
  key: string,
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs = NETWORK_TIMEOUT_MS, signal, ...options } = init;
  const endpoint = path.replace(/^\/?(rest\/v1\/)?/, '');
  const url = `${baseUrl.replace(/\/+$/, '')}/rest/v1/${endpoint}`;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: restHeaders(key, options.headers),
    });
    // fetch resolves at the headers. Keep the deadline through the small PostgREST payload,
    // leaving the original response readable, including a 409's duplicate-key code.
    if (response.body) await response.clone().arrayBuffer();
    return response;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
