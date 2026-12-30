import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveMode } from '@/lib/config';
import {
  clearAppData,
  KEYS,
  parsePrefs,
  readRaw,
  removeKey,
  serializePrefs,
  writeRaw,
} from '@/lib/storage';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

describe('resolveMode', () => {
  const url = 'https://example.org';
  it.each([
    [undefined, undefined, 'local'],
    [undefined, 'key', 'local'],
    [url, undefined, 'local'],
    ['', 'key', 'local'],
    [url, '', 'local'],
    [' \t', 'key', 'local'],
    [url, ' \n', 'local'],
    [` ${url} `, ' key ', 'supabase'],
  ])('with URL %j and key %j selects %s', (url, key, mode) => {
    expect(resolveMode(url, key)).toBe(mode);
  });
});

describe('display preferences', () => {
  it.each([
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ])('restores large text %s and high contrast %s', (largeText, highContrast) => {
    const prefs = { largeText, highContrast };
    expect(writeRaw(KEYS.prefs, serializePrefs(prefs))).toBe(true);
    expect(localStorage.getItem(KEYS.prefs)).toBe(JSON.stringify(prefs));
    expect(parsePrefs(readRaw(KEYS.prefs))).toEqual(prefs);
  });

  it.each([null, '{', '[]', 'null', '{"largeText":"true","highContrast":1}'])(
    'uses the default settings for %j',
    (raw) => {
      expect(parsePrefs(raw)).toEqual({ largeText: false, highContrast: false });
    },
  );
});

describe('browser storage', () => {
  it('handles blocked access to localStorage', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    expect(readRaw(KEYS.prefs)).toBeNull();
    expect(writeRaw(KEYS.prefs, '{}')).toBe(false);
    expect(() => removeKey(KEYS.prefs)).not.toThrow();
  });

  it('handles read, write and removal failures after storage is available', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError');
    });
    expect(readRaw(KEYS.progress)).toBeNull();
    expect(writeRaw(KEYS.progress, '{}')).toBe(false);
    expect(() => removeKey(KEYS.progress)).not.toThrow();
  });

  it('clears only app data in both areas even when a cache cannot be deleted', async () => {
    const deleteCache = vi.fn().mockRejectedValueOnce(new Error('Blocked')).mockResolvedValue(true);
    vi.stubGlobal('caches', {
      keys: async () => ['nse-pages-v1', 'other-pages', 'nse-static-v1'],
      delete: deleteCache,
    });
    writeRaw(KEYS.progress, '{}');
    writeRaw(KEYS.prefs, '{}');
    writeRaw(KEYS.adminPasscode, 'test', 'session');
    expect(localStorage.getItem(KEYS.adminPasscode)).toBeNull();
    expect(sessionStorage.getItem(KEYS.adminPasscode)).toBe('test');
    localStorage.setItem('other:prefs', 'keep');
    sessionStorage.setItem('other:session', 'keep');

    await clearAppData();

    expect(deleteCache).toHaveBeenCalledTimes(2);
    expect(deleteCache).toHaveBeenCalledWith('nse-pages-v1');
    expect(deleteCache).toHaveBeenCalledWith('nse-static-v1');
    expect(localStorage.length).toBe(1);
    expect(localStorage.getItem('other:prefs')).toBe('keep');
    expect(sessionStorage.length).toBe(1);
    expect(sessionStorage.getItem('other:session')).toBe('keep');
  });
});
