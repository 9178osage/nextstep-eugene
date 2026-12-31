import type { NextConfig } from 'next';
import { contentSecurityPolicy } from './src/lib/securityPolicy';

/**
 * Build version for the Service Worker URL and cache names.
 * Vercel builds use the first 12 characters of the commit SHA; other builds use a UTC timestamp.
 * The timestamp is kept in process.env so every build process that loads this file uses the same value.
 */
function resolveAppVersion(): string {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
  if (sha) return sha.slice(0, 12);

  const stamp =
    process.env.NSE_BUILD_STAMP || new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  process.env.NSE_BUILD_STAMP = stamp;
  return stamp;
}

const securityHeaders = [
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Permissions-Policy',
    value: 'geolocation=(), camera=(), microphone=(), browsing-topics=()',
  },
  {
    key: 'Content-Security-Policy',
    value: contentSecurityPolicy(),
  },
  ...(process.env.NODE_ENV === 'production' ? [
    { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  ] : []),
];

const noIndexHeaders = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The default development badge covers the first navigation tab on a phone.
  devIndicators: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: resolveAppVersion(),
  },
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      {
        source: '/manifest.json',
        headers: [{ key: 'Content-Type', value: 'application/manifest+json' }],
      },
      { source: '/admin', headers: noIndexHeaders },
      { source: '/admin/:path*', headers: noIndexHeaders },
    ];
  },
};

export default nextConfig;
