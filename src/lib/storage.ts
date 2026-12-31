// Safe access to localStorage and sessionStorage, plus the display-preference format.
//
// Storage may be missing or may throw on any access. There is no `window` during server rendering.
// Blocked storage and some private modes throw from the `window.localStorage` getter itself.
// Writes throw when the quota is full. Every function here catches these errors, so callers can
// keep working from memory (Requirements 6.8, 14.9, 16.14).

import type { Prefs } from './types';

/** The admin passcode and attempts use sessionStorage. All other keys use localStorage. */
export const KEYS = {
  prefs: 'nse:prefs',
  progress: 'nse:plan-progress',
  snapshot: 'nse:resource-snapshot',
  queue: 'nse:report-queue', // Local-only reports. Cloud queues append the destination URL.
  localResources: 'nse:local-resources',
  localReports: 'nse:local-reports',
  adminPasscode: 'nse:admin-passcode',
  adminAttempts: 'nse:admin-attempts',
} as const;

/** `'local'` is localStorage and `'session'` is sessionStorage. */
export type StorageArea = 'local' | 'session';

/** Prefix of every storage key the App writes. */
const KEY_PREFIX = 'nse:';

/** Prefix of every Cache Storage cache the Service Worker creates. */
const CACHE_PREFIX = 'nse-';

/** The Storage object, or null when it is missing or blocked. */
function getStorage(area: StorageArea): Storage | null {
  try {
    // Checking `window` first also keeps server code away from Node's own `localStorage` global.
    if (typeof window === 'undefined') return null;
    return (area === 'session' ? window.sessionStorage : window.localStorage) ?? null;
  } catch {
    // The getter throws a SecurityError when storage is blocked.
    return null;
  }
}

// Keep an unavailable store distinct from a successfully read, missing key.
function readItem(key: string, area: StorageArea): string | null | undefined {
  try {
    return getStorage(area)?.getItem(key);
  } catch {
    return undefined;
  }
}

/** The stored string, or null when the key is missing or storage can't be read. */
export function readRaw(key: string, area: StorageArea = 'local'): string | null {
  return readItem(key, area) ?? null;
}

/** True when the value was saved. False when storage is missing, blocked, or full. */
export function writeRaw(key: string, value: string, area: StorageArea = 'local'): boolean {
  try {
    const storage = getStorage(area);
    if (storage === null) return false;
    storage.setItem(key, value);
    return true;
  } catch {
    // QuotaExceededError, or storage was turned off after the page loaded.
    return false;
  }
}

export function removeKey(key: string, area: StorageArea = 'local'): void {
  try {
    getStorage(area)?.removeItem(key);
  } catch {
    // Storage can't be reached, so there is nothing to remove.
  }
}

// Only stores that can work in memory opt in. The queue and inbox still require
// a durable write to acknowledge a report. Never cache session credentials here.
const memory = new Map<string, { saved: string | null; value: string | null }>();

export function readLocalValue(key: string): string | null {
  const cached = memory.get(key);
  const raw = readItem(key, 'local');
  // Recheck the last durable value even before the storage event arrives. Keep
  // a failed write in memory only while that underlying value remains unchanged.
  if (raw === undefined || raw === cached?.saved) return cached?.value ?? null;
  memory.set(key, { saved: raw, value: raw });
  return raw;
}

export function writeLocalValue(key: string, value: string): boolean {
  const written = writeRaw(key, value);
  const raw = written ? value : readItem(key, 'local');
  const saved = raw === undefined ? memory.get(key)?.saved ?? null : raw;
  memory.set(key, { saved, value });
  return written;
}

const listeners = new Set<(key: string | null) => void>();
let clearChannel: BroadcastChannel | undefined;
const clearSignal = 'nse:clear';

function changed(key: string | null) {
  if (key === null) {
    memory.clear();
    // Session storage is per-tab, so each tab must remove its own admin session.
    removeAppKeys('session');
  }
  for (const listener of listeners) {
    try {
      listener(key);
    } catch {
      // A failed view update must not interrupt a clear or block the other stores.
      console.warn('Could not refresh a local view.');
    }
  }
}

function onStorage(event: StorageEvent) {
  if (event.storageArea && event.storageArea !== getStorage('local')) return;
  if (event.key === clearSignal) {
    if (event.newValue !== null) changed(null);
    return;
  }
  if (event.key !== null) {
    if (!event.key.startsWith(KEY_PREFIX)) return;
    if (event.newValue === null) memory.delete(event.key);
  }
  changed(event.key);
}

/** A null key signals a full clear, including values that never reached disk. */
export function subscribeLocalChanges(listener: (key: string | null) => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener('storage', onStorage);
    // Removing a missing key emits no storage event. Send a clear signal with no user data.
    try {
      if (window.BroadcastChannel) {
        clearChannel = new window.BroadcastChannel(clearSignal);
        clearChannel.onmessage = () => changed(null);
      }
    } catch {
      // Some browser settings block cross-tab channels.
    }
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      window.removeEventListener('storage', onStorage);
      clearChannel?.close();
      clearChannel = undefined;
    }
  };
}

/**
 * Deletes the App's data from this browser: Cache Storage caches whose names start with `nse-`,
 * then localStorage and sessionStorage keys that start with `nse:`. Data under other names is kept.
 * Never rejects. Reloading the page is up to the caller (Requirement 17.12).
 */
export async function clearAppData(): Promise<void> {
  await deleteAppCaches();
  // Keys go last, so a key written while the caches were being deleted is removed too.
  removeAppKeys('local');
  // Old browsers without BroadcastChannel can still alert tabs with only unsaved data.
  try {
    if (clearChannel) clearChannel.postMessage(null);
    else if (writeRaw(clearSignal, '1')) removeKey(clearSignal);
  } catch {
    if (writeRaw(clearSignal, '1')) removeKey(clearSignal);
  }
  changed(null);
}

async function deleteAppCaches(): Promise<void> {
  try {
    // Cache Storage only exists in secure contexts, and private modes may reject its calls.
    if (typeof caches === 'undefined') return;
    const names = await caches.keys();
    // allSettled, so one failed delete doesn't stop the others.
    await Promise.allSettled(
      names
        .filter((name) => name.startsWith(CACHE_PREFIX))
        .map(async (name) => caches.delete(name)),
    );
  } catch {
    // Leave the caches. The Service Worker deletes old-version caches when a new version activates.
  }
}

function removeAppKeys(area: StorageArea): void {
  const storage = getStorage(area);
  if (storage === null) return;
  // Collect the names first: removing a key while looping over indexes shifts the rest and skips some.
  const keys: string[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null && key.startsWith(KEY_PREFIX)) keys.push(key);
    }
  } catch {
    // Remove the keys found before the error.
  }
  for (const key of keys) {
    try {
      storage.removeItem(key);
    } catch {
      // Keep going with the other keys.
    }
  }
}

/** Large text and high contrast both off. */
export const DEFAULT_PREFS: Readonly<Prefs> = Object.freeze({
  largeText: false,
  highContrast: false,
});

/**
 * Reads a stored `nse:prefs` value. Never throws. Each flag is on only when the value is a JSON
 * object whose field is `true`. Null, invalid JSON, arrays, other JSON values, and fields of any
 * other type give `false`. The pre-paint script in the root layout applies the same rule.
 */
export function parsePrefs(raw: string | null): Prefs {
  if (raw === null) return { ...DEFAULT_PREFS };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ...DEFAULT_PREFS };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { ...DEFAULT_PREFS };
  const fields = data as Record<string, unknown>;
  return {
    largeText: fields.largeText === true,
    highContrast: fields.highContrast === true,
  };
}

/** `{"largeText":bool,"highContrast":bool}` with both fields always present, in this order. */
export function serializePrefs(prefs: Prefs): string {
  return JSON.stringify({
    largeText: prefs.largeText === true,
    highContrast: prefs.highContrast === true,
  });
}
