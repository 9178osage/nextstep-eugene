// Guards the `execArgv` setting in vitest.config.mts. Without it, Node 25+ keeps its own Web Storage in
// the test process: `window.localStorage` is undefined, `window.sessionStorage` is Node's object, and
// spies on `Storage.prototype` miss its calls.

import { afterEach, describe, expect, it, vi } from 'vitest';

const KEY = 'nse:test-environment';
const AREAS = ['localStorage', 'sessionStorage'] as const;

afterEach(() => {
  vi.restoreAllMocks();
  // `?.` keeps cleanup quiet when the setting is missing and localStorage is undefined.
  for (const area of AREAS) window[area]?.removeItem(KEY);
});

describe('test environment', () => {
  it.each(AREAS)('window.%s is a jsdom Storage', (area) => {
    expect(window[area]).toBeInstanceOf(Storage);
  });

  it.each(AREAS)('window.%s sets, gets, and removes a value', (area) => {
    const storage = window[area];
    storage.setItem(KEY, 'saved');
    expect(storage.getItem(KEY)).toBe('saved');
    storage.removeItem(KEY);
    expect(storage.getItem(KEY)).toBeNull();
  });

  it('a spy on Storage.prototype.setItem sees calls on both areas', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    window.localStorage.setItem(KEY, 'local');
    window.sessionStorage.setItem(KEY, 'session');
    expect(setItem).toHaveBeenCalledTimes(2);
    expect(setItem).toHaveBeenNthCalledWith(1, KEY, 'local');
    expect(setItem).toHaveBeenNthCalledWith(2, KEY, 'session');
  });
});
