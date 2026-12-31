import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { DEMO_PASSCODE, MIN_PROD_PASSCODE_LENGTH } from '../config';

export type AdminState = 'enabled' | 'demo' | 'disabled';

export function getAdminState(env: NodeJS.ProcessEnv = process.env): {
  state: AdminState;
  expected: string | null;
} {
  const passcode = env.ADMIN_PASSCODE ?? '';
  if (env.NODE_ENV === 'production' &&
      (Array.from(passcode.trim()).length < MIN_PROD_PASSCODE_LENGTH || /\p{Cc}/u.test(passcode))) {
    return { state: 'disabled', expected: null };
  }
  if (!passcode) return { state: 'demo', expected: DEMO_PASSCODE };
  return { state: 'enabled', expected: passcode };
}

/** Preserve every JS code unit and compare fixed-size buffers, even for different lengths. */
export function safeEqual(a: string, b: string): boolean {
  const digest = (s: string) => createHash('sha256').update(s, 'utf16le').digest();
  return timingSafeEqual(digest(a), digest(b));
}

export function checkAdmin(request: Request, env: NodeJS.ProcessEnv = process.env):
  | { ok: true }
  | { ok: false; status: 401 | 503; error: 'unauthorized' | 'admin_disabled' } {
  const { expected } = getAdminState(env);
  if (expected === null) return { ok: false, status: 503, error: 'admin_disabled' };
  const header = request.headers.get('authorization');
  const credential = header?.startsWith('NSE-UTF8 ')
    ? 'NSE-UTF8 ' + Buffer.from(expected, 'utf8').toString('base64')
    : 'Bearer ' + expected;
  if (!header || !safeEqual(header, credential)) {
    return { ok: false, status: 401, error: 'unauthorized' };
  }
  return { ok: true };
}
