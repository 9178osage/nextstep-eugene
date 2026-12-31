import { createHash, randomBytes } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { applyPreferences } from '@/lib/preferencesScript';
import { contentSecurityPolicy } from '@/lib/securityPolicy';

const preferencesHash = createHash('sha256').update(applyPreferences).digest('base64');

export function proxy(request: NextRequest) {
  const nonce = randomBytes(18).toString('base64');
  const policy = contentSecurityPolicy({ nonce, preferencesHash });
  // Next reads the request policy to add this nonce to framework and hydration scripts.
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = { matcher: '/admin/:path*' };
