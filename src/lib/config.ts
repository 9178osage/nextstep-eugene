// App-wide constants and the run mode.
//
// Client code imports this module, so it may read only NEXT_PUBLIC_* variables, and each one must
// be written as a literal `process.env.NEXT_PUBLIC_...` reference: Next.js inlines only that form
// at build time. Server-only values (the Supabase secret key and the admin passcode) are read under
// src/lib/server and never here.

/** Build version injected by next.config.ts; 'dev' outside a Next.js build (tests, scripts). */
export const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev';

export const PACIFIC_TZ = 'America/Los_Angeles';

/** Closing_Soon_Window: "Closing soon" shows when a place closes within this many minutes. */
export const CLOSING_SOON_MINUTES = 60;

/** How many days ahead the Hours_Engine looks for the next closing or opening. */
export const HORIZON_DAYS = 14;

/** Stale_Threshold: info last checked more than this many days ago may be old. */
export const STALE_DAYS = 90;

/** Live_Status recalculation interval while the Get Help page is visible. */
export const STATUS_TICK_MS = 60_000;

/** Timeout for resource refreshes and report sends. */
export const NETWORK_TIMEOUT_MS = 10_000;

/** Most reports the Offline_Queue keeps on the phone. */
export const QUEUE_LIMIT = 50;

/** Maximum reports in one page of the cloud inbox. */
export const REPORT_PAGE_SIZE = 100;

/** Version stored in each Resource_Snapshot. Snapshots with another version are discarded. */
export const SNAPSHOT_SCHEMA_VERSION = 1;

/**
 * Accepted only in development when ADMIN_PASSCODE is unset.
 * The admin login shows it, so it isn't a secret.
 */
export const DEMO_PASSCODE = 'eugene-demo';

/** In production, admin is off unless ADMIN_PASSCODE has at least this many characters. */
export const MIN_PROD_PASSCODE_LENGTH = 12;

/** Maximum text lengths in characters. `bodyBytes` limits API request bodies in UTF-8 bytes. */
export const LIMITS = {
  /** Report: suggested place name. */
  placeName: 120,
  /** Report: note, address, details, and hours. */
  reportText: 500,
  /** Resource name. */
  name: 120,
  /** Resource description. */
  description: 300,
  /** `hours.note` and `eligibilityNote`. */
  note: 300,
  /** Resource address. */
  address: 200,
  /** `website` and `sourceUrl`. */
  url: 300,
  bodyBytes: 32 * 1024,
} as const;

export type AppMode = 'local' | 'supabase';

/** Supabase settings that are safe to send to browsers. */
export interface SupabasePublicConfig {
  /** Project URL without a trailing slash. */
  url: string;
  /** Publishable key (`sb_publishable_...`) or a legacy anon key. */
  key: string;
}

/** Only a project origin can receive API keys. Allow local Supabase over HTTP in development. */
export function supabaseOrigin(value?: string, production = process.env.NODE_ENV === 'production'): string {
  const raw = value?.trim();
  if (raw && /^https?:\/\/[^/?#\\\s@]+\/*$/i.test(raw)) {
    try {
      const url = new URL(raw);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      const host = /^[a-z0-9.-]+$/i.test(url.hostname) || url.hostname.startsWith('[');
      if (host && (url.protocol === 'https:' || (!production && local))) return url.origin;
    } catch { /* Keep malformed URLs out of error messages. */ }
  }
  throw new Error('Set NEXT_PUBLIC_SUPABASE_URL to a valid HTTPS project origin.');
}

/** A blank pair selects local mode. A misconfigured destination must fail before any request. */
export function resolveSupabasePublic(url?: string, key?: string): SupabasePublicConfig | null {
  const trimmedUrl = url?.trim() ?? '';
  const trimmedKey = key?.trim() ?? '';
  if (trimmedUrl === '' || trimmedKey === '') return null;
  return { url: supabaseOrigin(trimmedUrl), key: trimmedKey };
}

/** Supabase_Mode when both values are non-empty after trimming; otherwise Local_Mode. */
export function resolveMode(url?: string, key?: string): AppMode {
  return resolveSupabasePublic(url, key) ? 'supabase' : 'local';
}

export const APP_MODE: AppMode = resolveMode(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

/** Non-null exactly when APP_MODE is 'supabase'. */
export const SUPABASE_PUBLIC: SupabasePublicConfig | null = resolveSupabasePublic(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);
