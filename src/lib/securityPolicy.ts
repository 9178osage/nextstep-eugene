import { SUPABASE_PUBLIC } from './config';

/** Public pages use static HTML with inline Next.js hydration scripts. Admin gets a fresh nonce. */
export function contentSecurityPolicy(admin?: { nonce: string; preferencesHash: string }): string {
  const development = process.env.NODE_ENV === 'development';
  const scripts = admin
    ? `'nonce-${admin.nonce}' 'sha256-${admin.preferencesHash}'`
    : "'unsafe-inline'";
  return [
    "default-src 'self'",
    `script-src 'self' ${scripts}` + (development ? " 'unsafe-eval'" : ''),
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "worker-src 'self'",
    "connect-src 'self'" + (SUPABASE_PUBLIC ? ' ' + SUPABASE_PUBLIC.url : '') +
      (development ? ' ws: wss:' : ''),
    "object-src 'none'",
    "frame-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ');
}
